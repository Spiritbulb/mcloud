'use server'
// Orders for the settings screens. Read and manual status changes only: orders are created by
// the checkout routes and settled by the payment callbacks, never from here.
import { createClient } from '@mcloud/db/server'
import type { Json } from '@mcloud/db/types'
import { FULFILLMENT_STATUSES, PAYMENT_STATUSES } from '@/components/store/order-logic'
import { requireManagedStore, type ActionResult } from './access'
import { buildListQuery, buildToDeliverCount, buildOrderLookup, cursorParam, orderNumberParam, pageOf, pagedViewParam } from './order-queries'
import type { OrderView } from '@/components/store/order-logic'
import { confirmPaymentPatch, markPaidPatch, rejectCodePatch, type Meta } from '@/lib/order-payment-logic'
import { withMetadataGuards } from '@mcloud/merchant/order-guards'
import { storefrontUrl } from '@mcloud/merchant/storefront-url'
import { sendEmail } from '@mcloud/mail'
import { codeRejectedEmail } from '@mcloud/mail/templates'
import { whatsappDigits } from '@/lib/section-context'

// The order's payment details changed between reading and writing (a callback or a new code).
const CHANGED = 'This order just changed. Reload and try again.'

// The lists the Orders screen offers, so the two cannot drift apart. Not re-exported: a
// 'use server' file may only export async functions.
const ORDER_STATUSES = PAYMENT_STATUSES


const ORDER_COLUMNS =
    'id, order_number, status, fulfillment_status, total, currency, customer_email, customer_phone, shipping_address, subtotal, tax, shipping, discount, notes, created_at, payment_status:metadata->>payment_status, amount_paid:metadata->>mpesa_amount_paid, mpesa_code:metadata->>mpesa_transaction_code, rejected_codes:metadata->mpesa_rejected_codes'

export type OrderRow = {
    id: string
    order_number: string
    status: string
    fulfillment_status: string | null
    total: number
    currency: string
    customer_email: string | null
    customer_phone: string | null
    /** { name, area, address } from checkout (or Reach); read with deliverTo(). */
    shipping_address: unknown
    subtotal: number
    tax: number
    shipping: number
    discount: number
    notes: string | null
    created_at: string
    payment_status: string | null
    amount_paid: string | null
    mpesa_code: string | null
    /** Codes the owner said were wrong, oldest first (JSON as stored). */
    rejected_codes: unknown
}
export type ItemRow = { order_id: string; title: string; image_url: string | null }

type Supabase = Awaited<ReturnType<typeof createClient>>

/** Thumbnails and counts for a set of orders, in one query (no N+1 per row). */
async function itemRowsFor(supabase: Supabase, ids: string[]): Promise<ItemRow[]> {
    if (ids.length === 0) return []
    const { data } = await supabase.from('order_items').select('order_id, title, image_url').in('order_id', ids)
    return data ?? []
}

/** Every order that still needs a step (To do). Uncapped: the list empties as orders are handled. */
export async function listTodoOrders(storeId: string) {
    const gate = await requireManagedStore(storeId)
    if (!gate.ok) return { ok: false as const, error: gate.error }
    const supabase = await createClient()
    const { data, error } = await buildListQuery(supabase.from('orders').select(ORDER_COLUMNS), { storeId: gate.storeId, view: 'todo', now: Date.now() })
    if (error) return { ok: false as const, error: 'Could not load orders' }
    const orders = (data ?? []) as OrderRow[]
    return { ok: true as const, orders, itemRows: await itemRowsFor(supabase, orders.map((o) => o.id)) }
}

/** How many orders wait to be delivered: the badge on the Orders tab. 0 when it can't tell. */
export async function countToDeliver(storeId: string): Promise<number> {
    const gate = await requireManagedStore(storeId)
    if (!gate.ok) return 0
    const supabase = await createClient()
    const { count, error } = await buildToDeliverCount(supabase.from('orders').select('id', { count: 'exact', head: true }), gate.storeId)
    return error ? 0 : count ?? 0
}

/** A page of Done, All, or one status (`paid`, `fulfilled`, `cancelled`), newest first, before `before`. */
export async function listOrders(storeId: string, opts: { view: Exclude<OrderView, 'todo'>; before?: string }) {
    const gate = await requireManagedStore(storeId)
    if (!gate.ok) return { ok: false as const, error: gate.error }
    // Both reach PostgREST filter syntax, and a server action can be called with anything.
    const view = pagedViewParam(opts?.view)
    const before = cursorParam(opts?.before)
    if (!view || before === null) return { ok: false as const, error: 'Could not load orders' }
    const supabase = await createClient()
    const { data, error } = await buildListQuery(supabase.from('orders').select(ORDER_COLUMNS), { storeId: gate.storeId, view, now: Date.now(), before })
    if (error) return { ok: false as const, error: 'Could not load orders' }
    const { rows, hasMore } = pageOf((data ?? []) as OrderRow[])
    return { ok: true as const, orders: rows, itemRows: await itemRowsFor(supabase, rows.map((o) => o.id)), hasMore }
}

/** One order by its number (from `?order=`), only if it belongs to this store. */
export async function getOrder(storeId: string, orderNumber: string) {
    const gate = await requireManagedStore(storeId)
    if (!gate.ok) return { ok: false as const, error: gate.error }
    const number = orderNumberParam(orderNumber)
    if (!number) return { ok: true as const, order: null, itemRows: [] as ItemRow[] }
    const supabase = await createClient()
    const { data, error } = await buildOrderLookup(supabase.from('orders').select(ORDER_COLUMNS), { storeId: gate.storeId, orderNumber: number })
    if (error) return { ok: false as const, error: 'Could not load the order' }
    const order = ((data ?? [])[0] ?? null) as OrderRow | null
    return { ok: true as const, order, itemRows: order ? await itemRowsFor(supabase, [order.id]) : [] }
}

export async function listOrderItems(storeId: string, orderId: string) {
    const gate = await requireManagedStore(storeId)
    if (!gate.ok) return { ok: false as const, error: gate.error }
    const supabase = await createClient()
    // Prove the order is this store's before returning its lines.
    const { data: order } = await supabase
        .from('orders').select('id').eq('id', orderId).eq('store_id', gate.storeId).maybeSingle()
    if (!order) return { ok: false as const, error: 'Order not found' }
    const { data } = await supabase
        .from('order_items')
        .select('id, title, variant_title, quantity, price, total, image_url')
        .eq('order_id', orderId)
    return { ok: true as const, items: data ?? [] }
}

export async function setOrderStatus(
    storeId: string,
    orderId: string,
    field: 'status' | 'fulfillment_status',
    value: string,
): Promise<ActionResult> {
    const gate = await requireManagedStore(storeId)
    if (!gate.ok) return gate

    const allowed: readonly string[] = field === 'status' ? ORDER_STATUSES : field === 'fulfillment_status' ? FULFILLMENT_STATUSES : []
    if (!allowed.includes(value)) return { ok: false, error: 'Invalid status' }

    const supabase = await createClient()
    const now = new Date().toISOString()
    // A store owner's "paid" is their word, not a provider's: record it (markPaidPatch), so the order always
    // shows it was paid and the admin page never offers to delete it as never-paid. payment_status is kept,
    // so an Undo back to pending leaves the order payable.
    let paidMeta: Json | undefined
    let readMeta: Meta | undefined
    let readStatus: string | undefined
    if (field === 'status' && value === 'paid') {
        const { data: current } = await supabase
            .from('orders').select('status, metadata').eq('id', orderId).eq('store_id', gate.storeId).maybeSingle()
        if (current && current.status !== 'paid') {
            readMeta = (current.metadata && typeof current.metadata === 'object' && !Array.isArray(current.metadata) ? current.metadata : {}) as Meta
            readStatus = current.status
            paidMeta = markPaidPatch(readMeta, gate.userId, now) as Json
        }
    }
    let update = supabase
        .from('orders')
        .update(
            field === 'status'
                ? { status: value, updated_at: now, ...(paidMeta ? { metadata: paidMeta } : {}) }
                : { fulfillment_status: value, updated_at: now },
        )
        .eq('id', orderId)
        .eq('store_id', gate.storeId)
    // Rewriting metadata: only over what was read, so a payment callback or a new code isn't overwritten.
    if (paidMeta && readStatus) update = withMetadataGuards(update.eq('status', readStatus), readMeta)
    const { data, error } = await update.select('id').maybeSingle()
    if (error) return { ok: false, error: 'Could not update the order.' }
    return data ? { ok: true } : { ok: false, error: paidMeta ? CHANGED : 'Could not update the order.' }
}

/** The pending order, scoped to the store, for the payment steps below. */
async function pendingOrder(supabase: Supabase, storeId: string, orderId: string) {
    const { data } = await supabase
        .from('orders').select('id, status, metadata').eq('id', orderId).eq('store_id', storeId).maybeSingle()
    if (!data) return { ok: false as const, error: 'Order not found' }
    if (data.status !== 'pending') return { ok: false as const, error: 'This order is no longer waiting for payment.' }
    const meta = (data.metadata && typeof data.metadata === 'object' && !Array.isArray(data.metadata) ? data.metadata : {}) as Meta
    return { ok: true as const, meta }
}

/**
 * The store owner says the money arrived (a checked M-Pesa code, or paid on delivery). Recorded as
 * the merchant's confirmation, not a provider's. Only a still-pending order changes, so a payment
 * settled by STK in the meantime is left alone.
 */
export async function confirmPayment(storeId: string, orderId: string): Promise<ActionResult> {
    const gate = await requireManagedStore(storeId)
    if (!gate.ok) return gate
    const supabase = await createClient()
    const order = await pendingOrder(supabase, gate.storeId, orderId)
    if (!order.ok) return order
    const now = new Date().toISOString()
    const update = supabase
        .from('orders')
        .update({ status: 'paid', metadata: confirmPaymentPatch(order.meta, gate.userId, now) as Json, updated_at: now })
        .eq('id', orderId)
        .eq('store_id', gate.storeId)
        .eq('status', 'pending')
    const { data, error } = await withMetadataGuards(update, order.meta).select('id').maybeSingle()
    if (error) return { ok: false, error: 'Could not update the order.' }
    return data ? { ok: true } : { ok: false, error: CHANGED }
}

/** The store owner could not find the shopper's code: clear it so the shopper can send it again. */
export async function rejectCode(storeId: string, orderId: string): Promise<ActionResult> {
    const gate = await requireManagedStore(storeId)
    if (!gate.ok) return gate
    const supabase = await createClient()
    const order = await pendingOrder(supabase, gate.storeId, orderId)
    if (!order.ok) return order
    const metadata = rejectCodePatch(order.meta)
    if (!metadata) return { ok: false, error: 'This order has no code to reject.' }
    const update = supabase
        .from('orders')
        .update({ metadata: metadata as Json, updated_at: new Date().toISOString() })
        .eq('id', orderId)
        .eq('store_id', gate.storeId)
        .eq('status', 'pending')
    // A code the shopper resent meanwhile must not be thrown away with the old one.
    const { data, error } = await withMetadataGuards(update, order.meta).select('id').maybeSingle()
    if (error) return { ok: false, error: 'Could not update the order.' }
    if (!data) return { ok: false, error: CHANGED }
    await emailCodeRejected(supabase, gate.storeId, orderId, String(order.meta.mpesa_transaction_code))
    return { ok: true }
}

/**
 * Tell the shopper their code was not found, when they left an email, so they know to send
 * another. Best-effort: the rejection is already saved and sendEmail never throws. One email per
 * rejected code (the idempotency key), however often the action is retried.
 */
async function emailCodeRejected(supabase: Supabase, storeId: string, orderId: string, code: string) {
    try {
        const [{ data: order }, { data: store }] = await Promise.all([
            supabase.from('orders').select('order_number, total, currency, customer_email').eq('id', orderId).eq('store_id', storeId).maybeSingle(),
            supabase.from('stores').select('name, slug, custom_domain, settings').eq('id', storeId).maybeSingle(),
        ])
        if (!order?.customer_email || !store) return
        const settings = (store.settings ?? {}) as { socialLinks?: { whatsapp?: unknown } }
        await sendEmail({
            to: order.customer_email,
            idempotencyKey: `code-rejected/${orderId}/${code}`,
            ...codeRejectedEmail({
                storeName: store.name,
                orderNumber: order.order_number,
                total: Number(order.total),
                currency: order.currency,
                code,
                orderUrl: `${storefrontUrl(store.slug, store.custom_domain)}/orders/${encodeURIComponent(order.order_number)}`,
                storeWhatsapp: whatsappDigits(settings.socialLinks?.whatsapp),
            }),
        })
    } catch (err) {
        console.error('[orders] code-rejected email failed (rejection still saved):', err)
    }
}
