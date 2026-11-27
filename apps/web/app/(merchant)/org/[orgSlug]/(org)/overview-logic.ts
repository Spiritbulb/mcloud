// Rules for the org Overview "Needs you" list: what a merchant must renew, top up or act on.
// Pure, no I/O. Plans do not auto-renew: a paid plan runs to period_end and then lapses.
import { PLAN_PRICE_KES } from '@mcloud/merchant/plans'
import {
    isCompletedDonation,
    isSale,
    isToConfirm,
    isToFulfil,
    isUnderpaid,
    type OrderFacts,
} from '@mcloud/merchant/order-rules'
import { formatMoney, summarizeRevenue, type CurrencyRevenue } from '@/app/admin/dashboard-logic'
import { LOW_BALANCE_THRESHOLD_KES } from '@/lib/wallet-math'

export type OverviewOrder = OrderFacts & { store_id: string; total: number | null; currency: string | null }
export type OverviewStoreRef = { id: string; name: string; slug: string }
export type ActiveSub = { store_id: string; plan: string | null; status: string; period_end: string | null }
export type MoneyInput =
    | { status: 'hidden' }
    | { status: 'error' }
    | { status: 'ok'; balanceCents: number; subs: ActiveSub[]; hourlyRatesCents: number[] }
export type NeedsYouKind = 'renew' | 'runway' | 'low-balance' | 'fulfil' | 'confirm' | 'underpaid'
export type NeedsYouItem = {
    id: string
    kind: NeedsYouKind
    icon: string
    title: string
    detail: string
    href: string
    action?: string
}
export type OrderFilter = 'to-fulfil' | 'to-confirm' | 'underpaid'
export type NeedsYouInput = {
    orgSlug: string
    stores: OverviewStoreRef[]
    orders: OverviewOrder[] | null
    money: MoneyInput
    orderHref: (storeSlug: string, filter: OrderFilter) => string
}

/** Most orders the Overview loads (newest first); past this the sales totals are flagged as partial. */
export const ORDER_CAP = 10_000

const DAY_MS = 86_400_000
const HOUR_MS = 3_600_000
const RENEW_WINDOW_MS = 7 * DAY_MS
const RUNWAY_WARN_DAYS = 7
const UNDERPAID_MAX_AGE_MS = 30 * DAY_MS

type PaidPlan = 'hobby' | 'pro'
const isPaid = (p: string | null): p is PaidPlan => p === 'hobby' || p === 'pro'
const label = (p: PaidPlan) => (p === 'pro' ? 'Pro' : 'Hobby')

/**
 * When a store's paid coverage ends: the latest period_end among active, unexpired hobby/pro rows
 * (so an early renewal counts), 'open-ended' if any such row has no period_end (admin grant),
 * or null when nothing covers it now.
 */
export function coverageEnd(
    subs: ActiveSub[],
    now: number,
): { end: number; plan: PaidPlan } | 'open-ended' | null {
    let best: { end: number; plan: PaidPlan } | null = null
    for (const s of subs) {
        if (s.status !== 'active' || !isPaid(s.plan)) continue
        if (!s.period_end) return 'open-ended'
        const end = Date.parse(s.period_end)
        if (!Number.isFinite(end) || end <= now) continue
        if (!best || end > best.end) best = { end, plan: s.plan }
    }
    return best
}

/** Days the wallet lasts at the given hourly rates, or null when nothing is billing. */
export function walletRunwayDays(balanceCents: number, hourlyRatesCents: number[]): number | null {
    if (hourlyRatesCents.length === 0) return null
    const perHour = hourlyRatesCents.reduce((a, b) => a + b, 0)
    if (perHour <= 0) return null
    return Math.max(0, balanceCents) / perHour / 24
}

function moneyItems(input: NeedsYouInput, now: number): NeedsYouItem[] {
    const { money, stores, orgSlug } = input
    if (money.status !== 'ok') return []
    const href = `/org/${orgSlug}/billing`
    const balanceKes = money.balanceCents / 100

    // Something is billing: a paid plan still running, or a server.
    let billable = money.hourlyRatesCents.length > 0
    const due: { store: OverviewStoreRef; end: number; plan: PaidPlan }[] = []
    for (const store of stores) {
        const cover = coverageEnd(money.subs.filter((s) => s.store_id === store.id), now)
        if (cover !== null) billable = true
        if (!cover || cover === 'open-ended') continue
        if (cover.end - now > RENEW_WINDOW_MS) continue
        due.push({ store, end: cover.end, plan: cover.plan })
    }
    // Renewals draw on the same wallet: soonest first, each checked against the running total.
    due.sort((a, b) => a.end - b.end)
    let owed = 0
    const items: NeedsYouItem[] = due.map(({ store, end, plan }) => {
        const days = Math.max(1, Math.ceil((end - now) / DAY_MS))
        const price = PLAN_PRICE_KES[plan]
        owed += price
        const short = balanceKes < owed
        return {
            id: `renew:${store.id}`,
            kind: 'renew',
            icon: 'autorenew',
            title: `Renew ${store.name}'s ${label(plan)}`,
            detail:
                `Expires in ${days} day${days === 1 ? '' : 's'} · ` +
                (short ? `top up ${formatMoney(Math.ceil(owed - balanceKes), 'KES')} first` : formatMoney(price, 'KES')),
            href,
            action: short ? 'Top up' : 'Renew',
        }
    })

    const runway = walletRunwayDays(money.balanceCents, money.hourlyRatesCents)
    const hasRunway = runway !== null && runway < RUNWAY_WARN_DAYS
    if (hasRunway) {
        const d = Math.floor(runway)
        items.push({
            id: 'runway',
            kind: 'runway',
            icon: 'dns',
            title: d < 1 ? 'Wallet covers less than a day of servers' : `Wallet covers about ${d} day${d === 1 ? '' : 's'} of servers`,
            detail: `${formatMoney(balanceKes, 'KES')} left at current server usage`,
            href,
            action: 'Top up',
        })
    }

    // Only when something bills: an org with free stores and no servers owes nothing.
    if (items.length === 0 && billable && balanceKes < LOW_BALANCE_THRESHOLD_KES) {
        items.push({
            id: 'low-balance',
            kind: 'low-balance',
            icon: 'account_balance_wallet',
            title: `Wallet is low (${formatMoney(balanceKes, 'KES')})`,
            detail: 'Top up so renewals and servers are not interrupted',
            href,
            action: 'Top up',
        })
    }
    return items
}

function orderItems(input: NeedsYouInput, now: number): NeedsYouItem[] {
    if (!input.orders) return []
    const fulfil: { n: number; item: NeedsYouItem }[] = []
    const confirm: NeedsYouItem[] = []
    const underpaid: NeedsYouItem[] = []

    for (const store of input.stores) {
        const mine = input.orders.filter((o) => o.store_id === store.id)

        const nFulfil = mine.filter(isToFulfil).length
        if (nFulfil > 0) {
            fulfil.push({
                n: nFulfil,
                item: {
                    id: `fulfil:${store.id}`,
                    kind: 'fulfil',
                    icon: 'inventory_2',
                    title: `${nFulfil} to fulfil`,
                    detail: store.name,
                    href: input.orderHref(store.slug, 'to-fulfil'),
                },
            })
        }

        const toConfirm = mine.filter((o) => isToConfirm(o, now))
        if (toConfirm.length > 0) {
            const oldest = Math.min(...toConfirm.map((o) => Date.parse(o.created_at as string)))
            const hours = Math.floor((now - oldest) / HOUR_MS)
            confirm.push({
                id: `confirm:${store.id}`,
                kind: 'confirm',
                icon: 'pending',
                title: `${toConfirm.length} payment${toConfirm.length === 1 ? '' : 's'} to confirm`,
                detail: `${store.name} · oldest waiting ${hours} h`,
                href: input.orderHref(store.slug, 'to-confirm'),
            })
        }

        const nUnder = mine.filter(
            (o) => isUnderpaid(o) && !!o.created_at && now - Date.parse(o.created_at) <= UNDERPAID_MAX_AGE_MS,
        ).length
        if (nUnder > 0) {
            underpaid.push({
                id: `underpaid:${store.id}`,
                kind: 'underpaid',
                icon: 'money_off',
                title: `${nUnder} underpaid`,
                detail: store.name,
                href: input.orderHref(store.slug, 'underpaid'),
            })
        }
    }
    fulfil.sort((a, b) => b.n - a.n)
    return [...fulfil.map((f) => f.item), ...confirm, ...underpaid]
}

export function needsYou(input: NeedsYouInput, now: number): { items: NeedsYouItem[]; complete: boolean } {
    return {
        items: [...moneyItems(input, now), ...orderItems(input, now)],
        complete: input.orders !== null && input.money.status !== 'error',
    }
}

export type DonationTotal = { currency: string; last30: number; count30: number }
export type SalesSummary = { sales: CurrencyRevenue[]; donations: DonationTotal[] }
export type StoreActivity = { sales30: number; currency: string | null; openOrders: number }

const WINDOW_MS = 30 * DAY_MS
const inWindow = (o: { created_at: string | null }, now: number) => {
    if (!o.created_at) return false
    const at = Date.parse(o.created_at)
    return Number.isFinite(at) && at <= now && at > now - WINDOW_MS
}
const currencyOf = (o: { currency: string | null }) => (o.currency || 'KES').toUpperCase()

/** Sales per currency (never summed across currencies) and completed donations in the last 30 days. */
export function salesSummary(orders: OverviewOrder[], now: number): SalesSummary {
    const sales = summarizeRevenue(orders.filter(isSale), now)
    const by = new Map<string, DonationTotal>()
    for (const o of orders) {
        if (!isCompletedDonation(o) || !inWindow(o, now)) continue
        if (typeof o.total !== 'number' || !Number.isFinite(o.total)) continue
        const currency = currencyOf(o)
        const row = by.get(currency) ?? { currency, last30: 0, count30: 0 }
        row.last30 += o.total
        row.count30 += 1
        by.set(currency, row)
    }
    const donations = [...by.values()].sort((a, b) => b.last30 - a.last30)
    return { sales, donations }
}

/**
 * Per store: 30-day sales in its most common order currency (other currencies are left out, never
 * summed in), that currency, and orders awaiting action. Only stores with orders appear.
 */
export function storeActivity(orders: OverviewOrder[], now: number): Map<string, StoreActivity> {
    const counts = new Map<string, Map<string, number>>()
    for (const o of orders) {
        const c = currencyOf(o)
        const m = counts.get(o.store_id) ?? new Map<string, number>()
        m.set(c, (m.get(c) ?? 0) + 1)
        counts.set(o.store_id, m)
    }
    const out = new Map<string, StoreActivity>()
    for (const [id, m] of counts) {
        const best = [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]
        out.set(id, { sales30: 0, currency: best[0], openOrders: 0 })
    }
    for (const o of orders) {
        const row = out.get(o.store_id)!
        if (
            isSale(o) &&
            inWindow(o, now) &&
            currencyOf(o) === row.currency &&
            typeof o.total === 'number' &&
            Number.isFinite(o.total)
        ) {
            row.sales30 += o.total
        }
        const open =
            isToFulfil(o) ||
            isToConfirm(o, now) ||
            (isUnderpaid(o) && !!o.created_at && now - Date.parse(o.created_at) <= UNDERPAID_MAX_AGE_MS)
        if (open) row.openOrders += 1
    }
    return out
}
