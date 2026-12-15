// Home's words: a greeting, one sentence about the week, the first-order banner and the to-do
// rows. Pure, so every line of copy is tested (home-logic.test.ts). Friendly and plain; never a
// row of zeros, and a seller who sold through Reach is never told they sold nothing.
import type { SentencePart } from '@mcloud/ui/kit/reach/sentence-logic'
import { monthlyOrderMessage, planEndMessage, type OrderNudge, type Plan, type PlanEndNotice } from '@mcloud/merchant/plans'
import type { ReachHome } from '@mcloud/merchant/reach-sales'

export type HomeLinks = { orders: string; toFulfil: string; analytics: string; reach: string; billing: string; reachApp: string }

/** "KES 1,450", "USD 20.00": the code then the amount. KES has no cents in practice. */
export function money(amount: number, currency: string): string {
    const digits = currency === 'KES' ? 0 : 2
    return `${currency} ${amount.toLocaleString('en-KE', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
}

export function hasSold(ownPaid: number, reachEver: number): boolean {
    return ownPaid > 0 || reachEver > 0
}

/** "Morning, Wanjiru 👋" (5 to 11), "Afternoon" (12 to 16), "Evening" (17 to 4). */
export function greeting(firstName: string | null, hour: number): string {
    const word = hour >= 5 && hour < 12 ? 'Morning' : hour >= 12 && hour < 17 ? 'Afternoon' : 'Evening'
    const name = firstName?.trim()
    return name ? `${word}, ${name} 👋` : `${word} 👋`
}

/**
 * The hour (0 to 23) at `date` in `timeZone`. Home renders on the server and then in the browser;
 * reading the hour in one fixed zone keeps both the same, where the browser's own clock would not.
 */
export function hourIn(date: Date, timeZone: string): number {
    const h = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone }).format(date)
    return Number(h) % 24
}

const people = (n: number) => (n === 1 ? '1 person' : `${n} people`)
const orders = (n: number) => (n === 1 ? '1 order' : `${n} orders`)

export function weekSentence(input: {
    currency: string
    /** Paid on the store's own site this week, in its currency. */
    ownSales: number
    ownOrders: number
    /** Visits this week. */
    views: number
    /** The seller's share of this week's Reach sales, always KES. */
    reachKes: number
    reachOrders: number
    /** Has the store ever sold, on its site or through Reach? */
    everSold: boolean
    links: HomeLinks
}): SentencePart[] {
    const { currency, ownSales, ownOrders, views, reachKes, reachOrders, everSold, links } = input
    const visited: SentencePart[] = views > 0
        ? ['This week ', { text: people(views), href: links.analytics }, ' visited your shop and you sold ']
        : ['This week you sold ']
    const ownSold = ownOrders > 0 && ownSales > 0
    const reachSold = reachOrders > 0 && reachKes > 0

    if (ownSold && reachSold && currency === 'KES') {
        return [...visited, { text: money(ownSales + reachKes, 'KES'), href: links.orders }, ', ',
            { text: `${money(reachKes, 'KES')} of it through Reach`, href: links.reach }, '.']
    }
    if (ownSold && reachSold) {
        return [...visited, { text: money(ownSales, currency), href: links.orders }, ` from ${orders(ownOrders)}, and `,
            { text: money(reachKes, 'KES'), href: links.reach }, ' through Reach.']
    }
    if (ownSold) return [...visited, { text: money(ownSales, currency), href: links.orders }, ` from ${orders(ownOrders)}.`]
    if (reachSold) return [...visited, { text: money(reachKes, 'KES'), href: links.reach }, ' through Reach.']

    if (everSold) {
        return views > 0
            ? ['This week ', { text: people(views), href: links.analytics }, ' visited your shop. No sales yet this week.']
            : ['No sales yet this week. Share your link to bring people in.']
    }
    const looked: SentencePart[] = views > 0
        ? [' ', { text: people(views), href: links.analytics }, views === 1 ? ' has looked so far.' : ' have looked so far.']
        : []
    return ['Your shop is live.', ...looked, ' Share your link and your first order could come today.']
}

/**
 * Shown when the store's first ever paid order has arrived, on its site or through Reach, until
 * the seller opens it. Only while that is the one paid order, and only if it came this week: an
 * established store, or one whose single order is old, is never told "someone just bought".
 */
export function firstOrderBanner(input: {
    ownPaid: number
    reachEver: number
    /** Paid orders this week, own site plus Reach. */
    weekOrders: number
    seen: boolean
}): { title: string; body: string; reach: boolean } | null {
    const { ownPaid, reachEver, weekOrders, seen } = input
    if (seen || ownPaid + reachEver !== 1 || weekOrders < 1) return null
    const reach = ownPaid === 0
    return {
        title: 'Your first order is in! 🎉',
        body: reach
            ? 'It came through Reach. Open the Reach app to see it and mark it delivered.'
            : 'Someone just bought from your shop. Open Orders to see it and get it on its way.',
        reach,
    }
}

export type HomeRow = { id: string; icon: string; title: string; href: string; external?: boolean; tone?: 'highlight' }

/** What needs the seller now. Empty when nothing does (the section then hides). */
export function todoRows(input: {
    toDeliver: number
    reachToDeliver: number
    nudge: OrderNudge | null
    plan: Plan
    /** The paid plan ends within a week or just ended (plans do not renew by themselves). */
    planEnd?: PlanEndNotice | null
    reach: ReachHome | null
    links: HomeLinks
    now?: Date
}): HomeRow[] {
    const { toDeliver, reachToDeliver, nudge, plan, planEnd, reach, links, now } = input
    const rows: HomeRow[] = []
    if (toDeliver > 0) {
        rows.push({ id: 'deliver', icon: 'local_shipping', title: `Deliver ${orders(toDeliver)}`, href: links.toFulfil, tone: 'highlight' })
    }
    if (reach && reachToDeliver > 0) {
        rows.push({
            id: 'deliver-reach', icon: 'hub', title: `Deliver ${reachToDeliver === 1 ? '1 Reach order' : `${reachToDeliver} Reach orders`}. Open the Reach app`,
            href: links.reachApp, external: true, tone: 'highlight',
        })
    }
    if (planEnd) {
        rows.push({
            id: 'plan-end', icon: 'workspace_premium', title: planEndMessage(planEnd, now), href: links.billing,
            ...(planEnd.level === 'ended' ? { tone: 'highlight' as const } : {}),
        })
    }
    if (nudge) rows.push({ id: 'plan', icon: 'workspace_premium', title: monthlyOrderMessage(nudge, plan), href: links.billing })
    if (reach?.approvalStatus === 'rejected') {
        rows.push({ id: 'reach-rejected', icon: 'report', title: 'Reach turned down your listing. See why', href: links.reach })
    } else if (reach?.listed && !reach.payoutPhoneSet) {
        rows.push({ id: 'reach-payout', icon: 'phone_iphone', title: 'Add the M-Pesa number Reach pays you on', href: links.reach })
    }
    return rows
}
