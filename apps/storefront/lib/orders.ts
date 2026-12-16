// lib/orders.ts
// Provider-agnostic order creation for the product checkout. The caller hands in
// ALREADY-PRICED lines — this core never computes or second-guesses a line price.
// Checkout authorizes prices by recomputing from product rows. Keeping price
// authority in the caller preserves the checkout invariant "the client never sets
// a product price."
//
// Delivery follows the same invariant: the caller passes a delivery zone's
// SERVER-FETCHED rate (see the checkout route, which looks the zone up by id
// and reads its rate from the DB) — never a client-sent shipping number.
import { createClient } from '@mcloud/db/server'
import type { Json } from '@mcloud/db/types'

export interface OrderLineInput {
  product_id: string | null
  variant_id?: string | null
  quantity: number
  price: number
  title: string
  variant_title?: string | null
  image_url?: string | null
}

/**
 * Which existing store customer a guest checkout attaches to: by phone when there is one, else by
 * email, else none (a new row). Never by a null phone: that matched whichever row happened to
 * have none, including signed-up shoppers.
 */
export function guestCustomerMatch(
  phoneKey: string | null,
  emailKey: string | null,
): { column: 'mpesa_phone' | 'email'; value: string } | null {
  if (phoneKey) return { column: 'mpesa_phone', value: phoneKey }
  if (emailKey) return { column: 'email', value: emailKey }
  return null
}

/** Postgres unique_violation: here, the orders (store_id, idempotency_key) index (SPI-10). */
export function isUniqueViolation(error: { code?: string } | null | undefined): boolean {
  return error?.code === '23505'
}

export interface DeliveryInput {
  zoneId: string
  optionId: string | null
  rate: number
  locationName: string
}

export interface CreateOrderInput {
  storeId: string
  guest: { mpesaPhone?: string; email?: string; whatsapp?: string }
  lines: OrderLineInput[]
  paymentMethod: 'mpesa' | 'paypal'
  idempotencyKey: string
  source: 'storefront'
  delivery?: DeliveryInput | null
  extraOrderMetadata?: Record<string, unknown>
}

export type CreateOrderResult =
  | { error: string; status: number; orderNumber?: undefined }
  | { error: null; orderNumber: string; total: number }

/** Floor each quantity to an integer >= 1 and compute per-line + subtotal. Pure. */
export function buildLineTotals(
  lines: OrderLineInput[],
): { items: (OrderLineInput & { total: number })[]; subtotal: number } {
  const items = lines.map((l) => {
    const quantity = Math.max(1, Math.floor(Number(l.quantity) || 0))
    return { ...l, quantity, total: l.price * quantity }
  })
  const subtotal = items.reduce((s, i) => s + i.total, 0)
  return { items, subtotal }
}

export async function createOrderWithPayment(input: CreateOrderInput): Promise<CreateOrderResult> {
  const { storeId, guest, paymentMethod, idempotencyKey, source, extraOrderMetadata, delivery } = input
  const method = paymentMethod === 'paypal' ? 'paypal' : 'mpesa'
  const admin = await createClient()

  // ── Idempotency: an existing order for this key is returned unchanged. ──
  const findPrior = async () => {
    const { data } = await admin
      .from('orders')
      .select('id, order_number, total')
      .eq('store_id', storeId)
      .eq('metadata->>idempotency_key', idempotencyKey)
      .maybeSingle()
    return data
  }
  const prior = await findPrior()
  if (prior) {
    return { error: null, orderNumber: prior.order_number, total: Number(prior.total) }
  }

  const { items, subtotal } = buildLineTotals(input.lines)
  const shipping = delivery?.rate ?? 0
  const total = subtotal + shipping // tax/discount are 0 today, matching checkout

  // ── Guest customer (matched within the store; see guestCustomerMatch). ──
  const phoneKey = guest.mpesaPhone?.trim() || null
  const emailKey = guest.email?.trim() || null
  const whatsapp = guest.whatsapp?.trim() || phoneKey

  let customerId: string
  const match = guestCustomerMatch(phoneKey, emailKey)
  const { data: existing } = match
    ? await admin
        .from('customers')
        .select('id')
        .eq('store_id', storeId)
        .eq(match.column, match.value)
        .limit(1)
        .maybeSingle()
    : { data: null }

  // A matched customer is reused as is. Checkout never changes an existing customer's email or
  // contact numbers: whoever knows a shopper's phone could otherwise take over their account
  // (email) or redirect the merchant's messages to them (WhatsApp).
  if (existing) {
    customerId = existing.id
  } else {
    const { data: created, error: ce } = await admin
      .from('customers')
      .insert({
        store_id: storeId,
        mpesa_phone: phoneKey,
        email: emailKey,
        whatsapp_number: whatsapp,
        first_name: 'Guest',
        last_name: '',
      })
      .select('id')
      .single()
    if (ce || !created) return { error: 'Could not start checkout', status: 500 }
    customerId = created.id
  }

  // Prices are in the store's currency, so the order is too; payments convert it for M-Pesa.
  const { data: storeRow } = await admin
    .from('stores')
    .select('currency')
    .eq('id', storeId)
    .maybeSingle()
  const storeCurrency = storeRow?.currency || 'KES'

  // ── Create the order (server-generated number, server-computed total). ──
  const orderNumber = `ORD-${Date.now()}-${Math.random().toString(36).slice(2, 11).toUpperCase()}`
  const { data: order, error: orderError } = await admin
    .from('orders')
    .insert({
      store_id: storeId,
      customer_id: customerId,
      order_number: orderNumber,
      status: 'pending',
      fulfillment_status: 'unfulfilled',
      subtotal,
      tax: 0,
      shipping,
      discount: 0,
      total,
      currency: storeCurrency,
      customer_email: emailKey,
      customer_phone: phoneKey,
      source,
      delivery_zone_id: delivery?.zoneId ?? null,
      delivery_option_id: delivery?.optionId ?? null,
      metadata: {
        idempotency_key: idempotencyKey,
        payment_method: method === 'mpesa' ? 'MPESA' : 'PayPal',
        payment_status: 'pending',
        mpesa_phone: phoneKey,
        whatsapp_number: whatsapp,
        ...(delivery ? { delivery_location: delivery.locationName, delivery_rate: delivery.rate } : {}),
        ...(extraOrderMetadata ?? {}),
      } as unknown as Json,
    })
    .select('id, order_number')
    .single()
  if (isUniqueViolation(orderError)) {
    // A simultaneous request with the same key got there first (double tap, or a retry sent while
    // the first was still running). The unique index on (store_id, idempotency_key) stopped the
    // second order; hand back the first one.
    const winner = await findPrior()
    if (winner) return { error: null, orderNumber: winner.order_number, total: Number(winner.total) }
  }
  if (orderError || !order) return { error: 'Could not create order', status: 500 }

  const { error: itemsError } = await admin.from('order_items').insert(
    items.map((i) => ({
      order_id: order.id,
      product_id: i.product_id,
      variant_id: i.variant_id ?? null,
      quantity: i.quantity,
      price: i.price,
      total: i.total,
      title: i.title,
      variant_title: i.variant_title ?? null,
      image_url: i.image_url ?? null,
    })),
  )
  if (itemsError) return { error: 'Could not create order items', status: 500 }

  return { error: null, orderNumber: order.order_number, total }
}