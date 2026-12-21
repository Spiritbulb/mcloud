// @route-kind: public — checkout; a shopper session decides the customer, else guest checkout where the store allows it; server re-prices, scoped to the store
// app/api/store/[slug]/checkout/route.ts
// Server-authoritative checkout. Replaces the browser creating customers/orders/
// order_items directly with the anon key — which let a client set ANY price/total
// (pay KES 1 for a KES 50k cart) and forge order numbers.
//
// The client sends only { productId, variantId, quantity } per line plus contact numbers
// and an idempotency key. This route:
//   - recomputes every price from the products/product_variants records (the only
//     trustworthy source) and computes the order total itself;
//   - generates the order_number server-side;
//   - dedupes on the client's idempotency key (stored in orders.metadata) so a
//     retry/double-submit returns the SAME order instead of creating a new one.
//   - resolves the delivery zone/rate from the DB by id — the client sends only
//     a deliveryZoneId, never a rate, and an unavailable/unknown zone 409s so
//     checkout is blocked (client is told to use the contact page instead).
//
// Who is ordering: a signed-in shopper (getStoreCustomer) orders as themselves, and the body's guest
// email is ignored; the order belongs to their customer row and carries their verified email.
// Without a session, the store must allow guest checkout (on unless the owner turned it off) and the
// body must carry the guest's email, so the receipt and later messages reach them; otherwise 401.
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@mcloud/db/server'
import { getActiveStoreId, getStoreCustomer } from '@/lib/customer-auth'
import { createOrderWithPayment, type OrderLineInput, type DeliveryInput } from '@/lib/orders'
import { MAX_LINE_QUANTITY, lineQuantity, stockShortfall } from '@/lib/checkout-stock'
import { normalizeContact } from '@/lib/checkout-customer-logic'
import { guestCheckoutAllowed, parseGuestEmail } from '@/lib/guest-checkout-logic'
import { parseCheckoutDetails } from '@/lib/checkout-details-logic'
import { countTaken, UNCOUNTED_ORDER_STATUSES } from '@/lib/seats'
import { guestOrderBlocked, recordGuestOrder } from '../../_route-ratelimit'


const noStore = { 'Cache-Control': 'no-store' }

interface LineInput {
    productId: string
    variantId?: string | null
    quantity: number
}
interface CheckoutBody {
    lines: LineInput[]
    contact?: { mpesaPhone?: unknown; whatsapp?: unknown }
    /** Only for a shopper who is not signed in, where the store allows guest checkout. */
    guestEmail?: unknown
    /** The shopper's full name and optional delivery details (building, landmark). */
    details?: { name?: unknown; address?: unknown }
    paymentMethod: 'mpesa' | 'paypal'
    idempotencyKey: string
    deliveryZoneId?: string | null
}

export async function POST(
    req: NextRequest,
    { params }: { params: Promise<{ slug: string }> },
) {
    const { slug } = await params

    let body: CheckoutBody
    try {
        body = (await req.json()) as CheckoutBody
    } catch {
        return NextResponse.json({ error: 'Invalid body' }, { status: 400, headers: noStore })
    }

    const { lines, contact, guestEmail, details, paymentMethod, idempotencyKey, deliveryZoneId } = body
    if (!Array.isArray(lines) || lines.length === 0) {
        return NextResponse.json({ error: 'Cart is empty' }, { status: 400, headers: noStore })
    }
    if (!idempotencyKey || typeof idempotencyKey !== 'string' || idempotencyKey.length > 128) {
        return NextResponse.json({ error: 'Missing idempotency key' }, { status: 400, headers: noStore })
    }
    const method = paymentMethod === 'paypal' ? 'paypal' : 'mpesa'

    const storeId = await getActiveStoreId(slug)
    if (!storeId) return NextResponse.json({ error: 'Store not found' }, { status: 404, headers: noStore })

    const admin = await createClient()
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || 'unknown'

    // Who is ordering, settled before any pricing work.
    const customer = await getStoreCustomer(storeId)
    let buyer: { customer: NonNullable<typeof customer> } | { guestEmail: string }
    if (customer) {
        buyer = { customer }
    } else {
        const { data: store } = await admin.from('stores').select('settings').eq('id', storeId).maybeSingle()
        if (!store || !guestCheckoutAllowed(store.settings)) {
            return NextResponse.json({ error: 'Sign in to place your order.' }, { status: 401, headers: noStore })
        }
        const email = parseGuestEmail(guestEmail)
        if (!email) {
            return NextResponse.json(
                { error: 'Enter a valid email address for your receipt.' },
                { status: 400, headers: noStore },
            )
        }
        buyer = { guestEmail: email }
        // A cap on guest orders per IP, since unpaid ones hold stock. Only newly created orders count,
        // so double taps and retries do not use it up.
        if (guestOrderBlocked(ip)) {
            return NextResponse.json(
                { error: 'Too many orders from your network. Sign in to order, or try again later.' },
                { status: 429, headers: noStore },
            )
        }
    }

    // ── Delivery zone: resolved and rate-authorized server-side. A missing,
    // unavailable, or foreign-store zone blocks checkout — the storefront UI
    // is expected to route the customer to the contact page in that case. ──
    let delivery: DeliveryInput | null = null
    if (deliveryZoneId) {
        const { data: zone } = await admin
            .from('delivery_zones')
            .select('id, location_name, rate, available, store_id')
            .eq('id', deliveryZoneId)
            .eq('store_id', storeId)
            .maybeSingle()

        if (!zone || !zone.available) {
            return NextResponse.json(
                { error: 'Delivery is not available for the selected location. Please use the contact page.' },
                { status: 409, headers: noStore },
            )
        }

        const { data: option } = await admin
            .from('delivery_options')
            .select('id')
            .eq('store_id', storeId)
            .eq('is_active', true)
            .limit(1)
            .maybeSingle()

        delivery = {
            zoneId: zone.id,
            optionId: option?.id ?? null,
            rate: Number(zone.rate ?? 0),
            locationName: zone.location_name,
        }
    }

    // ── Price authority: recompute every line from the real product/variant rows. ──
    // Fetch the products + variants referenced, scoped to this store, then price the
    // cart server-side. Any client-sent price is ignored entirely.
    const productIds = [...new Set(lines.map((l) => l.productId).filter(Boolean))]
    const variantIds = [...new Set(lines.map((l) => l.variantId).filter((v): v is string => !!v))]

    const { data: products } = await admin
        .from('products')
        .select('id, name, price, images, track_inventory, inventory_quantity')
        .eq('store_id', storeId)
        .eq('is_active', true) // the same rule as the store's product list: a hidden product can't be bought
        .in('id', productIds)
    const productMap = new Map((products ?? []).map((p) => [p.id, p]))

    const variantMap = new Map<string, { id: string; product_id: string; name: string; price: number; image_url: string | null }>()
    if (variantIds.length) {
        const { data: variants } = await admin
            .from('product_variants')
            .select('id, product_id, name, price, image_url')
            .not('is_active', 'is', false) // a switched-off option can't be bought; null is a legacy active row
            .in('id', variantIds)
        for (const v of variants ?? []) variantMap.set(v.id, v)
    }

    const items: {
        product_id: string
        variant_id: string | null
        quantity: number
        price: number
        total: number
        title: string
        variant_title: string | null
        image_url: string | null
    }[] = []

    for (const line of lines) {
        const qty = lineQuantity(line.quantity)
        if (qty === null) {
            return NextResponse.json(
                { error: `You can order at most ${MAX_LINE_QUANTITY} of an item.` },
                { status: 400, headers: noStore },
            )
        }
        const product = productMap.get(line.productId)
        if (!product) {
            return NextResponse.json(
                { error: 'A product in your cart is no longer available.' },
                { status: 409, headers: noStore },
            )
        }
        // A variant is only honoured if it belongs to this product (so to this store); otherwise we
        // price off the product. (The old client sent variantId === productId when
        // there was no real variant.)
        const variant =
            line.variantId && line.variantId !== line.productId ? variantMap.get(line.variantId) : undefined
        if (line.variantId && line.variantId !== line.productId && (!variant || variant.product_id !== product.id)) {
            return NextResponse.json(
                { error: 'A selected option is no longer available.' },
                { status: 409, headers: noStore },
            )
        }

        const price = Number(variant?.price ?? product.price)
        const firstImage = Array.isArray(product.images) ? (product.images[0] as string | undefined) : undefined
        items.push({
            product_id: product.id,
            variant_id: variant?.id ?? null,
            quantity: qty,
            price,
            total: price * qty,
            title: product.name,
            variant_title: variant?.name ?? null,
            image_url: variant?.image_url ?? firstImage ?? null,
        })
    }

    // ── Stock: a tracked product can't be sold past what is left. Orders that still hold stock are
    // counted (seats.ts: paid ones, and unpaid ones for 24 hours); a retry of this same checkout
    // is left out, so it isn't refused because of its own order. ──
    const trackedIds = (products ?? []).filter((p) => p.track_inventory !== false).map((p) => p.id)
    const taken = new Map<string, number>()
    if (trackedIds.length) {
        // Paged: PostgREST returns at most 1,000 rows a request, and a busy product has more lines than
        // that. Stopping at the first page would undercount what is taken and oversell.
        const PAGE = 1000
        const held: Array<{ product_id: string | null; quantity: number; orders: { status: string; source: string | null; created_at: string | null; metadata: unknown } }> = []
        let heldError: unknown = null
        for (let from = 0; ; from += PAGE) {
            const { data, error } = await admin
                .from('order_items')
                .select('id, product_id, quantity, orders!inner(status, source, created_at, store_id, metadata)')
                .in('product_id', trackedIds)
                .eq('orders.store_id', storeId)
                .not('orders.status', 'in', `(${UNCOUNTED_ORDER_STATUSES.join(',')})`)
                .order('id')
                .range(from, from + PAGE - 1)
            if (error) { heldError = error; break }
            held.push(...(data ?? []))
            if (!data || data.length < PAGE) break
        }
        if (heldError) {
            return NextResponse.json({ error: 'Could not check stock. Please try again.' }, { status: 503, headers: noStore })
        }
        const now = new Date()
        for (const id of trackedIds) {
            const rows = held.filter((h) => {
                if (h.product_id !== id) return false
                const meta = h.orders.metadata as Record<string, unknown> | null
                return meta?.idempotency_key !== idempotencyKey
            })
            taken.set(id, countTaken(rows.map((h) => ({ quantity: h.quantity, order: h.orders })), now))
        }
    }
    const short = stockShortfall(products ?? [], items.map((i) => ({ productId: i.product_id, quantity: i.quantity })), taken)
    if (short) {
        return NextResponse.json(
            { error: short.left > 0 ? `Only ${short.left} of ${short.name} left.` : `${short.name} is sold out.` },
            { status: 409, headers: noStore },
        )
    }

    const orderLines: OrderLineInput[] = items.map((i) => ({
        product_id: i.product_id,
        variant_id: i.variant_id,
        quantity: i.quantity,
        price: i.price,
        title: i.title,
        variant_title: i.variant_title,
        image_url: i.image_url,
    }))

    const result = await createOrderWithPayment({
        storeId,
        buyer,
        contact: normalizeContact(contact),
        details: parseCheckoutDetails(details),
        lines: orderLines,
        paymentMethod: method,
        idempotencyKey,
        source: 'storefront',
        delivery,
    })
    if (result.error !== null) {
        return NextResponse.json({ error: result.error }, { status: result.status, headers: noStore })
    }
    if ('guestEmail' in buyer && result.created) recordGuestOrder(ip)
    return NextResponse.json(
        { orderNumber: result.orderNumber, total: result.total },
        { status: 201, headers: noStore },
    )
}