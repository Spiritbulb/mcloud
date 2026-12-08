'use server'
// Orders for the settings screens. Read and manual status changes only: orders are created by
// the checkout routes and settled by the payment callbacks, never from here.
import { createClient } from '@mcloud/db/server'
import { FULFILLMENT_STATUSES, PAYMENT_STATUSES } from '@/components/store/order-logic'
import { requireManagedStore, type ActionResult } from './access'
import { buildListQuery, buildToDeliverCount, buildOrderLookup, cursorParam, orderNumberParam, pageOf, pagedViewParam } from './order-queries'
import type { OrderView } from '@/components/store/order-logic'

// The lists the Orders screen offers, so the two cannot drift apart. Not re-exported: a
// 'use server' file may only export async functions.
const ORDER_STATUSES = PAYMENT_STATUSES


const ORDER_COLUMNS =
    'id, order_number, status, fulfillment_status, total, currency, customer_email, customer_phone, subtotal, tax, shipping, discount, notes, created_at, payment_status:metadata->>payment_status, amount_paid:metadata->>mpesa_amount_paid'

export type OrderRow = {
    id: string
    order_number: string
    status: string
    fulfillment_status: string | null
    total: number
    currency: string
    customer_email: string | null
    customer_phone: string | null
    subtotal: number
    tax: number
    shipping: number
    discount: number
    notes: string | null
    created_at: string
    payment_status: string | null
    amount_paid: string | null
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
    const { data, error } = await supabase
        .from('orders')
        .update(
            field === 'status'
                ? { status: value, updated_at: new Date().toISOString() }
                : { fulfillment_status: value, updated_at: new Date().toISOString() },
        )
        .eq('id', orderId)
        .eq('store_id', gate.storeId)
        .select('id')
        .maybeSingle()
    return error || !data ? { ok: false, error: 'Could not update the order.' } : { ok: true }
}
