// Pure helpers for the store Orders screen (order-settings.tsx): filtering, stages and
// labels. No React or I/O, tested in order-logic.test.ts.

import { isToConfirm, isToFulfil, isUnderpaid } from '@mcloud/merchant/order-rules'
import { shopperCode } from '@/lib/order-payment-logic'
import type { SentencePart } from '@mcloud/ui/kit/reach/sentence-logic'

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
    fulfillment_status: string | null
    total: number | string
    payment_status?: string | null
    created_at?: string | null
}

/** The shared rules take nullable facts; callers that did not select them leave them out. */
function facts(o: OrderLike) {
    return { ...o, payment_status: o.payment_status ?? null, created_at: o.created_at ?? null }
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

// ── The Reach Orders page (docs/superpowers/specs/2026-12-08-reach-orders-design.md): each order's stage, its next
// step and note, and each list as a filter tree that is both evaluated here (tests) and sent to PostgREST (server),
// so the two readings of a stage cannot drift.

/** Pending orders this many days old or older are "Not paid" and leave To do. */
export const UNPAID_AFTER_DAYS = 7
const UNPAID_AFTER_MS = UNPAID_AFTER_DAYS * 86_400_000

export type OrderStage = 'awaiting-payment' | 'to-deliver' | 'delivered' | 'not-paid' | 'refunded' | 'cancelled' | 'other'
export type OrderTab = 'todo' | 'done' | 'all'

export type StageFacts = {
    status: string
    fulfillment_status: string | null
    created_at: string | null
    payment_status?: string | null
    /** `metadata.mpesa_amount_paid`: what M-Pesa actually received, in KES. */
    amount_paid?: string | number | null
    /** `metadata.mpesa_transaction_code`: the code the shopper typed, when they paid by hand. */
    mpesa_code?: string | null
    total: number | string
    currency: string
}

export type OrderChange = { field: 'status' | 'fulfillment_status'; value: string; label: string }

/** An order with no creation time never ages out of To do (it cannot be shown as overdue). */
function isStale(o: StageFacts, now: number): boolean {
    return !!o.created_at && now - Date.parse(o.created_at) >= UNPAID_AFTER_MS
}

export function orderStage(o: StageFacts, now: number): OrderStage {
    if (isToFulfil(o)) return 'to-deliver'
    if (o.status === 'paid') return 'delivered'
    if (o.status === 'pending') return isStale(o, now) ? 'not-paid' : 'awaiting-payment'
    if (o.status === 'refunded' || o.status === 'cancelled') return o.status
    return 'other'
}

export function tabOf(o: StageFacts, now: number): 'todo' | 'done' {
    const stage = orderStage(o, now)
    return stage === 'awaiting-payment' || stage === 'to-deliver' ? 'todo' : 'done'
}

export function stageLabel(o: StageFacts, now: number): string {
    switch (orderStage(o, now)) {
        case 'awaiting-payment': return 'Waiting for payment'
        case 'to-deliver': return o.fulfillment_status === 'partially_fulfilled' ? 'Paid · Partly delivered' : 'Paid · Not delivered'
        case 'delivered': return 'Delivered'
        case 'not-paid': return 'Not paid'
        case 'refunded': return 'Refunded'
        case 'cancelled': return 'Cancelled'
        default: return statusLabel(o.status)
    }
}

const MARK_PAID: OrderChange = { field: 'status', value: 'paid', label: 'Mark paid' }
const MARK_DELIVERED: OrderChange = { field: 'fulfillment_status', value: 'fulfilled', label: 'Mark delivered' }

/** The one button on the row. */
export function nextStep(o: StageFacts, now: number): OrderChange | null {
    const stage = orderStage(o, now)
    if (stage === 'awaiting-payment') return MARK_PAID
    if (stage === 'to-deliver') return MARK_DELIVERED
    return null
}

export function orderNote(o: StageFacts, now: number): string | null {
    const f = { ...o, payment_status: o.payment_status ?? null, created_at: o.created_at ?? null }
    if (isUnderpaid(f)) {
        const paid = Number(o.amount_paid)
        return o.currency === 'KES' && o.amount_paid != null && Number.isFinite(paid)
            ? `Customer paid KES ${paid.toLocaleString()} of ${Number(o.total).toLocaleString()}`
            : 'Customer paid less than the total'
    }
    if (o.status === 'pending' && o.payment_status === 'code_rejected') return 'Code rejected. Waiting for the customer to send it again.'
    const code = o.status === 'pending' ? shopperCode(o) : null
    if (code) return `M-Pesa code ${code}: check your M-Pesa messages.`
    if (isToConfirm(f, now)) return 'Customer may have paid. Check your M-Pesa messages.'
    return null
}

const createdAt = (o: StageFacts) => (o.created_at ? Date.parse(o.created_at) : 0)

/** To do's two lists, each oldest first (the longest-waiting at the top). */
export function todoGroups<T extends StageFacts>(orders: readonly T[], now: number): { awaiting: T[]; toDeliver: T[] } {
    const sorted = [...orders].sort((a, b) => createdAt(a) - createdAt(b))
    return {
        awaiting: sorted.filter((o) => orderStage(o, now) === 'awaiting-payment'),
        toDeliver: sorted.filter((o) => orderStage(o, now) === 'to-deliver'),
    }
}

// ── List filters: an OR of ANDs over three columns.

type Col = 'status' | 'fulfillment_status' | 'created_at'
export type Cond =
    | readonly [col: Col, op: 'eq' | 'neq' | 'gt' | 'lte', value: string]
    | readonly [col: Col, op: 'in' | 'notin', value: readonly string[]]
    | readonly [col: Col, op: 'is', value: null]
export type OrderQuery = readonly (readonly Cond[])[]
export type OrderView = 'todo' | 'done' | 'all' | 'paid' | 'fulfilled' | 'cancelled'

/** Paid and not delivered (isToFulfil): To do's "To deliver", and the count on the Orders tab. */
export const TO_DELIVER: OrderQuery = [
    // PostgREST's neq drops NULLs, and a paid order with no fulfilment value still needs delivering.
    [['status', 'eq', 'paid'], ['fulfillment_status', 'is', null]],
    [['status', 'eq', 'paid'], ['fulfillment_status', 'neq', 'fulfilled']],
]

/** The filter for a list; null means every order. */
export function orderViewQuery(view: OrderView, now: number): OrderQuery | null {
    const cutoff = new Date(now - UNPAID_AFTER_MS).toISOString()
    switch (view) {
        case 'todo': return [
            ...TO_DELIVER,
            // Exactly UNPAID_AFTER_DAYS old is Not paid (orderStage), so To do is strictly newer.
            [['status', 'eq', 'pending'], ['created_at', 'gt', cutoff]],
        ]
        case 'done': return [
            [['status', 'notin', ['paid', 'pending']]],
            [['status', 'eq', 'paid'], ['fulfillment_status', 'eq', 'fulfilled']],
            [['status', 'eq', 'pending'], ['created_at', 'lte', cutoff]],
        ]
        case 'all': return null
        // Today's rule (filterOrders): either axis equals the value.
        default: return [[['status', 'eq', view]], [['fulfillment_status', 'eq', view]]]
    }
}

function holds(c: Cond, o: StageFacts): boolean {
    const v = o[c[0]]
    switch (c[1]) {
        case 'is': return v == null
        case 'in': return v != null && c[2].includes(v)
        case 'notin': return v != null && !c[2].includes(v)
        // SQL comparisons with NULL are never true.
        case 'eq': return v != null && v === c[2]
        case 'neq': return v != null && v !== c[2]
        case 'gt': return v != null && Date.parse(v) > Date.parse(c[2])
        case 'lte': return v != null && Date.parse(v) <= Date.parse(c[2])
    }
}

/** Evaluates a filter the way Postgres would, for tests and the browser. */
export function matches(q: OrderQuery, o: StageFacts): boolean {
    return q.some((group) => group.every((c) => holds(c, o)))
}

function condString(c: Cond): string {
    switch (c[1]) {
        case 'is': return `${c[0]}.is.null`
        case 'in': return `${c[0]}.in.(${c[2].join(',')})`
        case 'notin': return `${c[0]}.not.in.(${c[2].join(',')})`
        default: return `${c[0]}.${c[1]}.${c[2]}`
    }
}

/** The filter as a PostgREST `.or()` argument. */
export function toPostgrest(q: OrderQuery): string {
    return q.map((g) => (g.length === 1 ? condString(g[0]) : `and(${g.map(condString).join(',')})`)).join(',')
}

/**
 * The orders a list shows, from everything the page has loaded (To do and the paged view hold overlapping orders):
 * one copy of each, those the view's rule admits, newest first, and `pinnedId` (a linked order) on top.
 * `to-confirm` and `underpaid` are today's filters over To do's orders.
 */
export function ordersInView<T extends StageFacts & { id: string }>(
    known: readonly T[],
    view: Exclude<OrderView, 'todo'> | 'to-confirm' | 'underpaid',
    now: number,
    pinnedId?: string | null,
): T[] {
    const seen = new Set<string>()
    const unique = known.filter((o) => !seen.has(o.id) && seen.add(o.id))
    const query = view === 'to-confirm' || view === 'underpaid' ? null : orderViewQuery(view, now)
    const shown = view === 'to-confirm' || view === 'underpaid'
        ? filterOrders(unique, view, now)
        : query ? unique.filter((o) => matches(query, o)) : unique
    return shown.sort((a, b) => (a.id === pinnedId ? -1 : b.id === pinnedId ? 1 : createdAt(b) - createdAt(a)))
}

// ── Row layout: lead with what was bought, a short number, a coloured stage, two switches in the opened order.

/** "Oraimo Nimbletype", "Sour Worms and 2 more"; sellers know an order by what was bought. */
export function orderTitle(items: readonly { title: string }[]): string {
    if (items.length === 0) return 'Order'
    return items.length === 1 ? items[0].title : `${items[0].title} and ${items.length - 1} more`
}

/** The random part of a storefront number (ORD-<time>-<random>), which is enough to tell orders apart. */
export function shortOrderNumber(orderNumber: string): string {
    return /^ORD-\d+-([A-Z0-9]+)$/.exec(orderNumber)?.[1] ?? orderNumber
}

export type StageTone = 'waiting' | 'deliver' | 'done' | 'muted' | 'stopped'

/** The status chip's colour. */
export function stageTone(o: StageFacts, now: number): StageTone {
    switch (orderStage(o, now)) {
        case 'awaiting-payment': return 'waiting'
        case 'to-deliver': return 'deliver'
        case 'delivered': return 'done'
        case 'refunded':
        case 'cancelled': return 'stopped'
        default: return 'muted'
    }
}

type Choice = { value: string; label: string }
export const PAYMENT_CHOICES: readonly Choice[] = [
    { value: 'pending', label: 'Waiting' },
    { value: 'paid', label: 'Paid' },
    { value: 'refunded', label: 'Refunded' },
    { value: 'cancelled', label: 'Cancelled' },
]
export const DELIVERY_CHOICES: readonly Choice[] = [
    { value: 'unfulfilled', label: 'Not yet' },
    { value: 'partially_fulfilled', label: 'Partly' },
    { value: 'fulfilled', label: 'Delivered' },
]

/** The delivery switch's current value (no value reads as not delivered). */
export function currentDelivery(o: Pick<StageFacts, 'fulfillment_status'>): string {
    return o.fulfillment_status ?? 'unfulfilled'
}

/** A switch choice as an order change, labelled as the switch says it. */
export function choiceChange(field: OrderChange['field'], value: string): OrderChange {
    const label = (field === 'status' ? PAYMENT_CHOICES : DELIVERY_CHOICES).find((c) => c.value === value)?.label ?? statusLabel(value)
    return { field, value, label }
}

// ── The page's sentence and its first view.

export function ordersSentence(
    groups: { awaiting: number; toDeliver: number },
    hrefs: { awaiting: string; toDeliver: string },
): SentencePart[] {
    const deliver = groups.toDeliver > 0 ? { text: `${groups.toDeliver} to deliver`, href: hrefs.toDeliver } : null
    const waiting = groups.awaiting > 0 ? { text: `${groups.awaiting} waiting for payment`, href: hrefs.awaiting } : null
    if (deliver && waiting) return [deliver, ' and ', waiting, '.']
    if (deliver || waiting) return [(deliver ?? waiting)!, '.']
    return ['Nothing waiting right now.']
}

export type InitialView = { tab: OrderTab; filter: OrderFilter | null; scrollTo: 'awaiting' | 'to-deliver' | null; order: string | null }

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

/** Where the page opens, from `?order=` (wins) or `?filter=` (old links from Home, Analytics and the org overview). */
export function initialView(params: { filter?: string | string[]; order?: string | string[] }): InitialView {
    const order = first(params.order)?.trim() || null
    const view: InitialView = { tab: 'todo', filter: null, scrollTo: null, order }
    if (order) return view
    const filter = parseOrderFilter(params.filter)
    if (filter === 'to-fulfil') return { ...view, scrollTo: 'to-deliver' }
    if (filter === 'pending') return { ...view, scrollTo: 'awaiting' }
    if (filter === 'to-confirm' || filter === 'underpaid') return { ...view, filter }
    if (filter === 'all') return first(params.filter) === 'all' ? { ...view, tab: 'all' } : view // unknown values parse to 'all'
    return { ...view, tab: 'all', filter }
}
