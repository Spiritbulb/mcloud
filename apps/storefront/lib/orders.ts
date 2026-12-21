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
import { newOrderNumber } from '@/lib/order-number'
import type { Json } from '@mcloud/db/types'
import type { StoreCustomer } from '@/lib/customer-auth'
import { contactBackfill, type CheckoutContact } from '@/lib/checkout-customer-logic'
import { exactIlike } from '@/lib/customer-auth-logic'
import { nameParts, shippingAddressFor, type CheckoutDetails } from '@mcloud/merchant/checkout-details-logic'

export interface OrderLineInput {
  product_id: string | null
  variant_id?: string | null
  quantity: number
  price: number
  title: string
  variant_title?: string | null
  image_url?: string | null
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
  /**
   * Who is ordering. A signed-in shopper (getStoreCustomer): the order belongs to their row. A guest
   * (only where the store allows guest checkout): an email, already checked by parseGuestEmail, that
   * the receipt and later messages go to.
   */
  buyer: { customer: StoreCustomer } | { guestEmail: string }
  contact: CheckoutContact
  /** Name and delivery details typed at checkout (both optional here; the checkout form asks for the name). */
  details?: CheckoutDetails
  lines: OrderLineInput[]
  paymentMethod: 'mpesa' | 'paypal'
  idempotencyKey: string
  source: 'storefront'
  delivery?: DeliveryInput | null
  extraOrderMetadata?: Record<string, unknown>
}

export type CreateOrderResult =
  | { error: string; status: number; orderNumber?: undefined }
  /** `created` is false when an earlier order for the same idempotency key was handed back. */
  | { error: null; orderNumber: string; total: number; created: boolean }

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
  const { storeId, buyer, contact, details = { name: null, address: null }, paymentMethod, idempotencyKey, source, extraOrderMetadata, delivery } = input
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
    return { error: null, orderNumber: prior.order_number, total: Number(prior.total), created: false }
  }

  const { items, subtotal } = buildLineTotals(input.lines)
  const shipping = delivery?.rate ?? 0
  const total = subtotal + shipping // tax/discount are 0 today, matching checkout

  let customer: StoreCustomer
  if ('customer' in buyer) {
    customer = buyer.customer
    // ── The shopper's customer row (store-scoped, made by getStoreCustomer). Checkout never changes
    // its email, and fills a phone or WhatsApp number only where the row has none: whoever knows a
    // shopper's phone must not be able to redirect the merchant's messages. Each fill is its own
    // conditional update, so a number saved by another request in the meantime is never overwritten. ──
    const { data: row } = await admin
      .from('customers')
      .select('mpesa_phone, whatsapp_number, first_name')
      .eq('id', customer.id)
      .eq('store_id', storeId)
      .maybeSingle()
    if (!row) return { error: 'Could not start checkout', status: 500 }
    const fill = contactBackfill(row, contact)
    if (fill.mpesa_phone) {
      await admin
        .from('customers')
        .update({ mpesa_phone: fill.mpesa_phone })
        .eq('id', customer.id)
        .eq('store_id', storeId)
        .or('mpesa_phone.is.null,mpesa_phone.eq.')
    }
    if (fill.whatsapp_number) {
      await admin
        .from('customers')
        .update({ whatsapp_number: fill.whatsapp_number })
        .eq('id', customer.id)
        .eq('store_id', storeId)
        .or('whatsapp_number.is.null,whatsapp_number.eq.')
    }
    // The name, like the numbers, only where the row has none.
    if (details.name && !row.first_name?.trim()) {
      await admin
        .from('customers')
        .update(nameParts(details.name))
        .eq('id', customer.id)
        .eq('store_id', storeId)
        .or('first_name.is.null,first_name.eq.')
    }
  } else {
    const guest = await guestCustomer(admin, storeId, buyer.guestEmail, contact, details.name)
    if (!guest) return { error: 'Could not start checkout', status: 500 }
    customer = guest
  }

  // Prices are in the store's currency, so the order is too; payments convert it for M-Pesa.
  const { data: storeRow } = await admin
    .from('stores')
    .select('currency')
    .eq('id', storeId)
    .maybeSingle()
  const storeCurrency = storeRow?.currency || 'KES'

  // ── Create the order (server-generated number, server-computed total). ──
  const orderNumber = newOrderNumber()
  const { data: order, error: orderError } = await admin
    .from('orders')
    .insert({
      store_id: storeId,
      customer_id: customer.id,
      order_number: orderNumber,
      status: 'pending',
      fulfillment_status: 'unfulfilled',
      subtotal,
      tax: 0,
      shipping,
      discount: 0,
      total,
      currency: storeCurrency,
      customer_email: customer.email,
      customer_phone: contact.mpesaPhone,
      shipping_address: shippingAddressFor(details, delivery?.locationName ?? null),
      source,
      delivery_zone_id: delivery?.zoneId ?? null,
      delivery_option_id: delivery?.optionId ?? null,
      metadata: {
        idempotency_key: idempotencyKey,
        payment_method: method === 'mpesa' ? 'MPESA' : 'PayPal',
        payment_status: 'pending',
        mpesa_phone: contact.mpesaPhone,
        whatsapp_number: contact.whatsapp,
        ...('guestEmail' in buyer ? { guest_checkout: true } : {}),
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
    if (winner) return { error: null, orderNumber: winner.order_number, total: Number(winner.total), created: false }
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
  if (itemsError) {
    // Never leave an order with no lines behind: a retry with the same key would find it and hand it back.
    await admin.from('orders').delete().eq('id', order.id)
    return { error: 'Could not create order items', status: 500 }
  }

  return { error: null, orderNumber: order.order_number, total, created: true }
}
type Admin = Awaited<ReturnType<typeof createClient>>

/**
 * The store's customer row for a guest's email: the one that already has it, or a new one. The email
 * is not verified, so an existing row is used exactly as it is: a guest who types someone else's
 * address must not change that customer's phone or WhatsApp number (which would redirect the
 * merchant's messages) or anything else. The order joins that customer's history, which is where it
 * belongs if the address is really theirs; the guest gains no access to the account.
 */
async function guestCustomer(
  admin: Admin,
  storeId: string,
  email: string,
  contact: CheckoutContact,
  name: string | null,
): Promise<StoreCustomer | null> {
  const lookup = async () => {
    const { data } = await admin
      .from('customers')
      .select('id')
      .eq('store_id', storeId)
      .ilike('email', exactIlike(email))
      .limit(1)
      .maybeSingle()
    return data ? { id: data.id, email } : null
  }
  const found = await lookup()
  if (found) return found

  const { data: created, error } = await admin
    .from('customers')
    .insert({
      store_id: storeId,
      email,
      mpesa_phone: contact.mpesaPhone,
      whatsapp_number: contact.whatsapp,
      ...(name ? nameParts(name) : { first_name: '', last_name: '' }),
    })
    .select('id')
    .single()
  if (created) return { id: created.id, email }
  // Two checkouts with the same new email at once: the (store_id, lower(email)) index let the other win.
  if (isUniqueViolation(error)) return lookup()
  return null
}
