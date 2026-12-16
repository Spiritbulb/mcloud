// The store funnel (SPI-82): how far new stores get, from the start page to a first sale and a
// paid plan. Pure: the page reads the rows and hands them here. Tested in funnel-logic.test.ts.
//
// Step 1 counts people (first visit to /start in the window). Steps 2 to 7 count the stores
// created in the window, each step on its own: a store that got a visitor without setting up
// payments still counts as visited. So every later step is a share of the stores created.

export const FUNNEL_DAYS = 30

/** Order states that mean the customer paid (same set as the store Overview). */
export const PAID_ORDER_STATUSES = ['paid', 'processing', 'shipped', 'delivered'] as const

/** Reach payout states that mean the shopper paid (same set as reach-sales.ts). */
export const SOLD_PAYOUT_STATUSES = ['held', 'released', 'paid_out'] as const

/** Subscription states that mean the store paid for a plan at some point. */
export const PAID_PLAN_STATUSES = ['active', 'expired'] as const

/** Payment providers that let a store take money. */
export const PAYMENT_PROVIDERS = ['mpesa', 'paypal', 'stripe'] as const

export type FunnelStepId = 'start' | 'store' | 'product' | 'payments' | 'visitor' | 'order' | 'paid_plan'

export type FunnelStore = { id: string; settings: unknown }

export type FunnelInput = {
    /** People whose first visit to /start was in the window; null while it isn't recorded yet. */
    startVisits: number | null
    /** Stores created in the window. */
    stores: readonly FunnelStore[]
    /** Store ids, among those stores, that reached each step. Ids of other stores are ignored. */
    withProduct: Iterable<string>
    withPayments: Iterable<string>
    withVisit: Iterable<string>
    withOrder: Iterable<string>
    withPaidPlan: Iterable<string>
}

export type FunnelStep = {
    id: FunnelStepId
    label: string
    /** Name under the chart's column. */
    short: string
    detail: string
    /** null: not recorded yet. */
    count: number | null
    /** Share of the stores created (0..1), for steps 3 to 7; null for steps 1 and 2. */
    shareOfStores: number | null
    /** Stores that reached the step before but not this one (steps 3 to 7, in funnel order). */
    lostFromPrevious: number | null
}

/** True when the store's own "Share your link" checklist step was used. */
export function linkShared(settings: unknown): boolean {
    if (!settings || typeof settings !== 'object') return false
    const checklist = (settings as Record<string, unknown>).setup_checklist
    return !!checklist && typeof checklist === 'object' && (checklist as Record<string, unknown>).link_shared === true
}

function countIn(ids: ReadonlySet<string>, reached: Iterable<string>): Set<string> {
    const out = new Set<string>()
    for (const id of reached) if (ids.has(id)) out.add(id)
    return out
}

export function buildFunnel(input: FunnelInput): FunnelStep[] {
    const ids = new Set(input.stores.map((s) => s.id))
    const total = ids.size

    const visited = countIn(ids, input.withVisit)
    for (const s of input.stores) if (linkShared(s.settings)) visited.add(s.id)

    const later: { id: FunnelStepId; label: string; short: string; detail: string; reached: Set<string> }[] = [
        { id: 'product', label: 'Added a first product', short: 'Product', detail: 'At least one product', reached: countIn(ids, input.withProduct) },
        { id: 'payments', label: 'Set up a way to get paid', short: 'Payments', detail: 'M-Pesa, PayPal or Stripe turned on', reached: countIn(ids, input.withPayments) },
        { id: 'visitor', label: 'Shared the link or had a visitor', short: 'Shared or visited', detail: 'Copied the store link, or the store had a page view (the owner\'s own visits count too)', reached: visited },
        { id: 'order', label: 'Got a first paid order', short: 'First sale', detail: 'A paid order in the store, or a paid Reach order for its products', reached: countIn(ids, input.withOrder) },
        { id: 'paid_plan', label: 'Moved to a paid plan', short: 'Paid plan', detail: 'Paid for Hobby or Pro at least once', reached: countIn(ids, input.withPaidPlan) },
    ]

    const steps: FunnelStep[] = [
        {
            id: 'start',
            label: 'Opened the start page',
            short: 'Start page',
            detail: 'People, first visit to the start page',
            count: input.startVisits,
            shareOfStores: null,
            lostFromPrevious: null,
        },
        {
            id: 'store',
            label: 'Created a store',
            short: 'Store created',
            detail: 'New stores',
            count: total,
            shareOfStores: null,
            lostFromPrevious: null,
        },
    ]

    let previous = ids
    for (const step of later) {
        let lost = 0
        for (const id of previous) if (!step.reached.has(id)) lost += 1
        steps.push({
            id: step.id,
            label: step.label,
            short: step.short,
            detail: step.detail,
            count: step.reached.size,
            shareOfStores: total > 0 ? step.reached.size / total : null,
            lostFromPrevious: lost,
        })
        previous = step.reached
    }
    return steps
}

/** The step (3 to 7) that loses the most stores, or null when none loses any. */
export function biggestDrop(steps: readonly FunnelStep[]): FunnelStep | null {
    let worst: FunnelStep | null = null
    for (const s of steps) {
        if (s.lostFromPrevious === null || s.lostFromPrevious === 0) continue
        if (!worst || s.lostFromPrevious > (worst.lostFromPrevious ?? 0)) worst = s
    }
    return worst
}

/** "42%" style, or an en dash when there is nothing to divide by. */
export function formatShare(share: number | null): string {
    if (share === null) return '–'
    return `${Math.round(share * 100)}%`
}
