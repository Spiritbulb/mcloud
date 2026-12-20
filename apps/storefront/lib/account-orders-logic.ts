// What the shopper's account page says about each order. Pure; the dashboard page renders it.
// Wording follows describeOrder() in order-view.ts, which heads the order page itself.

export type ChipTone = 'waiting' | 'done' | 'danger' | 'muted'

/** Where an order stands, short enough for a chip. Statuses in use: pending|paid|cancelled|refunded. */
export function orderChip(status: string, fulfillmentStatus: string | null): { label: string; tone: ChipTone } {
    if (status === 'cancelled') return { label: 'Cancelled', tone: 'danger' }
    if (status === 'refunded') return { label: 'Refunded', tone: 'muted' }
    if (status !== 'paid') return { label: 'Awaiting payment', tone: 'waiting' }
    if (fulfillmentStatus === 'fulfilled') return { label: 'Fulfilled', tone: 'done' }
    return { label: 'Paid · being prepared', tone: 'done' }
}

/** "Gift Box and 2 more": what was bought leads, as in the store's own Orders list. */
export function orderTitle(items: readonly { title: string }[]): string {
    if (items.length === 0) return 'Order'
    return items.length === 1 ? items[0].title : `${items[0].title} and ${items.length - 1} more`
}

export function greetingName(firstName: string | null | undefined, email: string | null | undefined): string {
    return firstName?.trim() || email?.split('@')[0] || 'there'
}
