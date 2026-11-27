// Pure helpers for the store Orders screen (order-settings.tsx): filtering, headline numbers and
// labels. No React or I/O, tested in order-logic.test.ts.

import { isToConfirm, isToFulfil, isUnderpaid } from '@mcloud/merchant/order-rules'

export const ORDER_FILTERS = ['all', 'to-fulfil', 'to-confirm', 'underpaid', 'pending', 'paid', 'fulfilled', 'cancelled'] as const
export type OrderFilter = (typeof ORDER_FILTERS)[number]

/** The `?filter=` value of the Orders page; anything unknown means "all". */
export function parseOrderFilter(raw: string | string[] | undefined): OrderFilter {
    const value = Array.isArray(raw) ? raw[0] : raw
    return (ORDER_FILTERS as readonly string[]).includes(value ?? '') ? (value as OrderFilter) : 'all'
}

/**
 * The payment and fulfilment values the merchant can set by hand; order-actions validates against
 * these same lists. They must stay inside the database's check constraints (orders_status_check,
 * orders_fulfillment_status_check), or the update fails: partially_paid and voided were offered
 * here once and every save of them errored.
 */
export const PAYMENT_STATUSES = ['pending', 'paid', 'refunded', 'cancelled'] as const
export const FULFILLMENT_STATUSES = ['unfulfilled', 'partially_fulfilled', 'fulfilled'] as const

type OrderLike = {
    status: string
    fulfillment_status: string
    total: number | string
    is_donation?: string | boolean | null
    payment_status?: string | null
    created_at?: string | null
}

/** The shared rules take nullable facts; callers that did not select them leave them out. */
function facts(o: OrderLike) {
    return { ...o, is_donation: o.is_donation ?? null, payment_status: o.payment_status ?? null, created_at: o.created_at ?? null }
}

/**
 * A filter matches on either axis, so "fulfilled" finds fulfilled orders whatever their payment state.
 * "to-fulfil", "to-confirm" and "underpaid" are the shared rules the org Overview counts with.
 */
export function filterOrders<T extends OrderLike>(orders: readonly T[], filter: string, now: number = Date.now()): T[] {
    if (filter === 'all') return [...orders]
    if (filter === 'to-fulfil') return orders.filter((o) => isToFulfil(facts(o)))
    if (filter === 'to-confirm') return orders.filter((o) => isToConfirm(facts(o), now))
    if (filter === 'underpaid') return orders.filter((o) => isUnderpaid(facts(o)))
    return orders.filter((o) => o.status === filter || o.fulfillment_status === filter)
}

/** Headline numbers. Revenue counts paid orders only. */
export function orderStats(orders: readonly OrderLike[]) {
    const paid = orders.filter((o) => o.status === 'paid')
    return {
        total: orders.length,
        pending: orders.filter((o) => o.status === 'pending').length,
        paid: paid.length,
        revenue: paid.reduce((sum, o) => sum + Number(o.total), 0),
    }
}

export function filterCounts(orders: readonly OrderLike[], now: number = Date.now()): Record<OrderFilter, number> {
    const counts = { all: orders.length } as Record<OrderFilter, number>
    for (const f of ORDER_FILTERS.slice(1)) counts[f] = filterOrders(orders, f, now).length
    return counts
}

/** "partially_paid" -> "Partially paid"; "to-fulfil" -> "To fulfil". */
export function statusLabel(status: string | null | undefined): string {
    if (!status) return '—'
    if (status === 'to-fulfil') return 'To fulfil'
    if (status === 'to-confirm') return 'To confirm'
    const words = status.replace(/_/g, ' ')
    return words.charAt(0).toUpperCase() + words.slice(1)
}

export function formatMoney(currency: string, value: number | string): string {
    return `${currency} ${Number(value).toLocaleString(undefined, { maximumFractionDigits: 2 })}`
}

/** "1 item", "3 items". */
export function itemCount(n: number | undefined): string {
    const count = n ?? 0
    return count === 1 ? '1 item' : `${count} items`
}
