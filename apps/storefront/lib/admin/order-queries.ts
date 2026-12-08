// How the Orders actions (order-actions.ts) build their queries, kept out of the 'use server' file so it can be
// tested with a recording fake. Every query starts scoped to one store; the caller has run requireManagedStore.
import { TO_DELIVER, orderViewQuery, toPostgrest, type OrderView } from '@/components/store/order-logic'

export const ORDER_PAGE_SIZE = 100

/** The PostgREST builder methods these queries use. */
export interface QueryLike {
    eq(column: string, value: string): this
    or(filters: string): this
    lt(column: string, value: string): this
    order(column: string, options: { ascending: boolean }): this
    limit(count: number): this
}

/** To do is uncapped (it empties as orders are handled); every other view is paged newest first. */
export function buildListQuery<Q extends QueryLike>(q: Q, opts: { storeId: string; view: OrderView; now: number; before?: string }): Q {
    let query = q.eq('store_id', opts.storeId)
    const filter = orderViewQuery(opts.view, opts.now)
    if (filter) query = query.or(toPostgrest(filter))
    if (opts.view === 'todo') return query.order('created_at', { ascending: false })
    if (opts.before) query = query.lt('created_at', opts.before)
    return query.order('created_at', { ascending: false }).limit(ORDER_PAGE_SIZE + 1)
}

/** Orders to deliver, for the count on the Orders tab (the caller selects with count: 'exact', head: true). */
export function buildToDeliverCount<Q extends QueryLike>(q: Q, storeId: string): Q {
    return q.eq('store_id', storeId).or(toPostgrest(TO_DELIVER))
}

/** One order by its number (what links and the Reach app carry), only within the store. */
export function buildOrderLookup<Q extends QueryLike>(q: Q, opts: { storeId: string; orderNumber: string }): Q {
    return q.eq('store_id', opts.storeId).eq('order_number', opts.orderNumber).limit(1)
}

/** An order number from the browser: trimmed, at most 64 characters, else null. */
export function orderNumberParam(raw: unknown): string | null {
    if (typeof raw !== 'string') return null
    const value = raw.trim()
    return value && value.length <= 64 ? value : null
}

/** A page from a query that fetched one row more than ORDER_PAGE_SIZE. */
export function pageOf<T>(rows: readonly T[]): { rows: T[]; hasMore: boolean } {
    return { rows: rows.slice(0, ORDER_PAGE_SIZE), hasMore: rows.length > ORDER_PAGE_SIZE }
}

const PAGED_VIEWS: readonly string[] = ['done', 'all', 'paid', 'fulfilled', 'cancelled']

/** A paged view from the browser: one of the known lists, else null (it reaches PostgREST filter syntax). */
export function pagedViewParam(raw: unknown): Exclude<OrderView, 'todo'> | null {
    return typeof raw === 'string' && PAGED_VIEWS.includes(raw) ? (raw as Exclude<OrderView, 'todo'>) : null
}

const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/

/** A "Show more" cursor from the browser: undefined for none, the timestamp if it is one, else null (refuse). */
export function cursorParam(raw: unknown): string | undefined | null {
    if (raw === undefined) return undefined
    return typeof raw === 'string' && TIMESTAMP.test(raw) && Number.isFinite(Date.parse(raw)) ? raw : null
}
