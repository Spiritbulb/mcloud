/* eslint-disable @typescript-eslint/no-explicit-any -- the reach_* tables are not in the generated database types */
// Reach marketplace checkout: create a pending order in the Reach store and fire the STK push.
// The order only becomes 'paid' when PalPluss confirms (see /api/webhooks/palpluss/reach).
// Prices always come from the database, never from the app. Shared by the WorkOS buyer route
// (/reach/orders, old app builds) and the shopper route (/reach/shop/orders).
//
// Safe to retry (SPI-10): the app sends an idempotencyKey per checkout attempt, and a request with
// a key already used returns that order (and prompts again only when the last prompt failed). A
// unique index on (store_id, metadata->>'idempotency_key') stops a simultaneous double submit.
// Builds that send no key are matched by cart fingerprint against the shopper's unpaid orders from
// the last 15 minutes, so a resent checkout resumes the order instead of making a second one.
import { allowStkPrompt } from '@/lib/stk-ratelimit'
import { initiateStkPush } from '@/lib/palpluss'
import { areaLabel } from '@mcloud/merchant/reach-areas'
import { loadAreas, loadVendorIndex } from './catalog'
import { vendorForProduct, type VendorIndex } from './catalog-logic'
import {
    PAYMENT_SETTLE_MS,
    RESUME_WINDOW_MS,
    cartFingerprint,
    payerTag,
    readIdempotencyKey,
    retryAction,
    sameCheckout,
    type PaymentState,
} from './checkout-logic'
import { reachDb } from './db'
import { reconcilePayment } from './payments'
import { REACH_STORE_ID, priceForBuyer, settingsFor } from './store-config'

const PHONE_RE = /^(?:\+254|254|0)\d{9}$/

/** Who is paying. A WorkOS buyer (old builds) has userId; a shopper has shopperId and email. */
export interface Payer {
    userId?: string
    shopperId?: string
    email?: string
}

export type CheckoutResult =
    | { ok: true; orderId: string; orderNumber: string; total: number }
    | { ok: false; status: number; error: string }

const failed = (status: number, error: string): CheckoutResult => ({ ok: false, status, error })

export async function createReachOrder(payer: Payer, input: unknown): Promise<CheckoutResult> {
    const appUrl = process.env.NEXT_PUBLIC_ADMIN_ORIGIN
    if (!appUrl) return failed(500, 'Server misconfigured: NEXT_PUBLIC_ADMIN_ORIGIN not set')

    const body = input as {
        phone?: string
        areaId?: string
        address?: string
        lines?: { product_id?: string; quantity?: number }[]
        idempotencyKey?: unknown
    } | null

    const phone = typeof body?.phone === 'string' ? body.phone.trim() : ''
    if (!PHONE_RE.test(phone)) return failed(400, 'Enter a valid Kenyan phone number')
    if (!body?.lines?.length) return failed(400, 'lines is required')
    const keyRead = readIdempotencyKey(body.idempotencyKey)
    if (!keyRead.ok) return failed(400, 'Invalid idempotencyKey')
    const idempotencyKey = keyRead.key
    const payerId = payerTag(payer)
    if (!payerId) return failed(401, 'Sign in to check out')

    // Where to deliver. The vendor needs this to bring the order, so it is not optional.
    const areaId = typeof body.areaId === 'string' ? body.areaId : ''
    const address = typeof body.address === 'string' ? body.address.trim().replace(/\s+/g, ' ') : ''
    if (!areaId) return failed(400, 'Choose where we are delivering to')
    if (address.length < 4 || address.length > 200) return failed(400, 'Add a street, building or landmark so the seller can find you')

    // Merge duplicate lines and validate quantities
    const wanted = new Map<string, number>()
    for (const l of body.lines) {
        const qty = Number(l.quantity)
        if (typeof l.product_id !== 'string' || !Number.isInteger(qty) || qty < 1 || qty > 50) {
            return failed(400, 'Invalid item in cart')
        }
        wanted.set(l.product_id, (wanted.get(l.product_id) ?? 0) + qty)
    }
    const ids = [...wanted.keys()]

    const db = await reachDb()

    // ── A retry of a checkout that already made an order gets that order back. This runs before
    // the stock and catalogue checks, so a retry of an order that was paid (and took the last
    // item) is not refused as sold out. ──
    const fingerprint = cartFingerprint({ payer: payerId, phone, areaId, address, lines: wanted })
    const prior = idempotencyKey
        ? await findOrderByKey(db, idempotencyKey)
        : await findRecentUnpaidOrder(db, payerId, fingerprint)
    if (prior) return resumeOrder(db, prior, { payer, payerId, fingerprint, phone, appUrl })

    if (!allowStkPrompt(payer.userId ?? payer.shopperId ?? 'anonymous', phone)) {
        return failed(429, 'Too many payment prompts. Wait a few minutes and try again.')
    }

    // Products may belong to any listed store; the vendor is whoever sells that product.
    const { data: products, error: pErr } = await db
        .from('products')
        .select('id, store_id, name, price, images, inventory_quantity, track_inventory')
        .in('id', ids)
        .eq('is_active', true)
    if (pErr) return failed(500, pErr.message)
    if ((products ?? []).length !== ids.length) return failed(400, 'Some items are no longer available')

    // Only vendors that deliver to the buyer's area can sell to them, so a cart built in one area
    // cannot be paid for into another.
    let index
    let areas
    try {
        areas = await loadAreas(db)
        if (!areas.some((a) => a.id === areaId)) return failed(400, 'That delivery area is not available')
        index = await loadVendorIndex(db, areaId)
    } catch (e) {
        return failed(500, e instanceof Error ? e.message : 'Could not load vendors')
    }

    let subtotal = 0
    const items: any[] = []
    const owed = new Map<string, number>() // vendor -> what they get (their base price, no markup)

    for (const p of products as any[]) {
        const qty = wanted.get(p.id)!
        const vendorId = vendorForProduct(p, index)?.id
        if (!vendorId) return failed(400, `${p.name} is not available in your area`)
        const tracked = p.track_inventory ?? true
        const left = p.inventory_quantity ?? 0
        if (tracked && left < qty) return failed(409, `Only ${left} left of ${p.name}`)

        const unit = priceForBuyer(Number(p.price), REACH_STORE_ID)
        subtotal += unit * qty
        items.push({
            product_id: p.id,
            title: p.name,
            quantity: qty,
            price: unit,
            total: unit * qty,
            image_url: p.images?.[0] ?? null,
        })
        owed.set(vendorId, (owed.get(vendorId) ?? 0) + Math.round(Number(p.price) * qty))
    }

    const settings = settingsFor(REACH_STORE_ID)
    const fee = settings.paymentModel === 'escrow' ? settings.serviceFeeKes : 0
    const total = subtotal + fee

    const orderNumber = `RCH-${Date.now().toString(36).toUpperCase()}`
    const { data: order, error: oErr } = await db
        .from('orders')
        .insert({
            store_id: REACH_STORE_ID,
            order_number: orderNumber,
            status: 'pending',
            fulfillment_status: 'unfulfilled',
            subtotal,
            total,
            currency: 'KES',
            customer_phone: phone,
            shipping_address: { area_id: areaId, area: areaLabel(areas, areaId), address, phone },
            metadata: {
                ...(idempotencyKey ? { idempotency_key: idempotencyKey } : {}),
                reach: { area_id: areaId, payer: payerId, fingerprint },
            },
            source: 'reach',
        })
        .select('id, order_number')
        .single()
    if (oErr?.code === '23505' && idempotencyKey) {
        // Lost the race to a simultaneous request with the same key: that one owns the order.
        const winner = await findOrderByKey(db, idempotencyKey)
        if (winner) return resumeOrder(db, winner, { payer, payerId, fingerprint, phone, appUrl })
    }
    if (oErr || !order) return failed(500, oErr?.message ?? 'Could not create order')

    const cleanup = async () => {
        await db.from('order_items').delete().eq('order_id', order.id)
        await db.from('orders').delete().eq('id', order.id) // payouts + payments cascade
    }

    const { error: iErr } = await db.from('order_items').insert(items.map((i) => ({ ...i, order_id: order.id })))
    if (iErr) {
        await cleanup()
        return failed(500, iErr.message)
    }

    if (payer.email) {
        // The shopper becomes a customer of the Reach store (their order history) and of every
        // store they bought from, so merchants see who bought. Best effort: it never fails checkout.
        const customerId = await linkCustomers(db, payer.email, [REACH_STORE_ID, ...vendorStoreIds(index, owed)])
        if (customerId) await db.from('orders').update({ customer_id: customerId }).eq('id', order.id)
    }

    const { error: poErr } = await db
        .from('reach_vendor_payouts')
        .insert([...owed].map(([vendor_id, amount_kes]) => ({ order_id: order.id, vendor_id, amount_kes })))
    if (poErr) {
        await cleanup()
        return failed(500, poErr.message)
    }

    const started = await startPayment(db, { orderId: order.id, payer, phone, total, appUrl })
    if (started === 'no-payment-row') {
        await cleanup()
        return failed(500, 'Could not start payment')
    }
    if (started !== 'ok') return failed(502, started.error)

    return { ok: true, orderId: order.id, orderNumber: order.order_number, total }
}

/** Record a payment for the order and fire the STK push. A failed push is recorded on the payment. */
async function startPayment(
    db: any,
    p: { orderId: string; payer: Payer; phone: string; total: number; appUrl: string },
): Promise<'ok' | 'no-payment-row' | { error: string }> {
    const { data: payment, error: payErr } = await db
        .from('reach_payments')
        .insert({ order_id: p.orderId, user_id: p.payer.userId ?? null, shopper_id: p.payer.shopperId ?? null, phone: p.phone, amount_kes: p.total })
        .select('id')
        .single()
    if (payErr || !payment) return 'no-payment-row'

    try {
        const stk = await initiateStkPush({
            amountKes: p.total,
            phone: p.phone,
            accountReference: payment.id.replace(/-/g, '').slice(0, 12),
            transactionDesc: 'Reach order',
            callbackUrl: `${p.appUrl}/api/webhooks/palpluss/reach`,
        })
        await db.from('reach_payments').update({ palpluss_transaction_id: stk.transactionId }).eq('id', payment.id)
        return 'ok'
    } catch (e) {
        const message = e instanceof Error ? e.message : 'Failed to start payment'
        await db
            .from('reach_payments')
            .update({ status: 'failed', failure_reason: message, settled_at: new Date().toISOString() })
            .eq('id', payment.id)
        return { error: message }
    }
}

interface PriorOrder {
    id: string
    order_number: string
    status: string
    total: number | string
    customer_phone: string | null
    metadata: any
}

const PRIOR_COLS = 'id, order_number, status, total, customer_phone, metadata'

async function findOrderByKey(db: any, key: string): Promise<PriorOrder | null> {
    const { data } = await db
        .from('orders')
        .select(PRIOR_COLS)
        .eq('store_id', REACH_STORE_ID)
        .eq('metadata->>idempotency_key', key)
        .maybeSingle()
    return data ?? null
}

/** For builds that send no key: this payer's unpaid order for the very same cart, from the last 15 minutes. */
async function findRecentUnpaidOrder(db: any, payerId: string, fingerprint: string): Promise<PriorOrder | null> {
    const { data } = await db
        .from('orders')
        .select(PRIOR_COLS)
        .eq('store_id', REACH_STORE_ID)
        .eq('status', 'pending')
        .eq('metadata->reach->>fingerprint', fingerprint)
        .eq('metadata->reach->>payer', payerId)
        .gte('created_at', new Date(Date.now() - RESUME_WINDOW_MS).toISOString())
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
    return data ?? null
}

/**
 * The checkout came back for an order that already exists. Hand it back, prompting again only when
 * its last prompt failed, was cancelled or expired (retryAction). Never makes a second order.
 */
async function resumeOrder(
    db: any,
    order: PriorOrder,
    ctx: { payer: Payer; payerId: string; fingerprint: string; phone: string; appUrl: string },
): Promise<CheckoutResult> {
    const same = sameCheckout(order.metadata?.reach, ctx.payerId, ctx.fingerprint)
    // A key from someone else, or reused for a different cart, is the app's mistake: never resume it.
    if (same === 'not-yours') return failed(409, 'This checkout has expired. Please start again.')
    if (same === 'changed') return failed(409, 'Your cart changed. Please start the checkout again.')

    const { data: pay } = await db
        .from('reach_payments')
        .select('id, status, created_at')
        .eq('order_id', order.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()

    let payment: PaymentState | null = pay?.status ?? null
    if (pay && payment === 'pending' && Date.now() - new Date(pay.created_at).getTime() > PAYMENT_SETTLE_MS) {
        try {
            payment = await reconcilePayment(pay.id)
        } catch {
            // PalPluss hiccup: treat as still pending, so no second prompt is sent on a guess
        }
    }

    const total = Number(order.total)
    const existing: CheckoutResult = { ok: true, orderId: order.id, orderNumber: order.order_number, total }
    const action = retryAction(order.status, payment)
    if (action === 'return') return existing
    if (action === 'closed') return failed(409, 'This order was closed. Please start a new checkout.')

    if (!allowStkPrompt(ctx.payer.userId ?? ctx.payer.shopperId ?? 'anonymous', ctx.phone)) {
        return failed(429, 'Too many payment prompts. Wait a few minutes and try again.')
    }
    const started = await startPayment(db, { orderId: order.id, payer: ctx.payer, phone: order.customer_phone ?? ctx.phone, total, appUrl: ctx.appUrl })
    if (started === 'no-payment-row') return failed(500, 'Could not start payment')
    if (started !== 'ok') return failed(502, started.error)
    return existing
}

/** The mcloud stores of the vendors on this order (legacy vendors have none). */
function vendorStoreIds(index: VendorIndex, owed: Map<string, number>): string[] {
    return [...owed.keys()].map((id) => index.byId.get(id)?.storeId).filter((id): id is string => !!id)
}

/**
 * Make sure `email` is a customer of each store, the same rows a web storefront sign-in creates
 * (apps/storefront/lib/customer-auth.ts). Returns the Reach store's customer id, or null.
 */
async function linkCustomers(db: any, email: string, storeIds: string[]): Promise<string | null> {
    let reachCustomerId: string | null = null
    for (const storeId of [...new Set(storeIds)]) {
        try {
            const { data: found } = await db.from('customers').select('id').eq('store_id', storeId).eq('email', email).maybeSingle()
            let id = found?.id ?? null
            if (!id) {
                const { data: created } = await db
                    .from('customers')
                    .insert({ store_id: storeId, email, first_name: '', last_name: '' })
                    .select('id')
                    .single()
                id = created?.id ?? null
            }
            if (storeId === REACH_STORE_ID) reachCustomerId = id
        } catch {
            // best effort
        }
    }
    return reachCustomerId
}
