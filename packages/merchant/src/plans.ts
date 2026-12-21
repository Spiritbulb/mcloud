// Single source of truth for pricing tiers. Tier limits and feature flags are
// static config (versioned in code, not the DB). The decision helpers are pure
// so they are unit-testable without a database; DB-touching resolvers live in
// plans-server.ts and call planFromActiveRow.

export type Plan = 'free' | 'hobby' | 'pro'

export interface PlanFeatures {
  customDomain: boolean
  advancedAnalytics: boolean
  removeBranding: boolean
  blogPages: boolean
  prioritySupport: boolean
}

export type FeatureKey = keyof PlanFeatures

export interface PlanLimits {
  products: number
  members: number
  monthlyOrders: number
  /** Pages per site, Home included. */
  pages: number
  features: PlanFeatures
}

export const PLAN_LIMITS: Record<Plan, PlanLimits> = {
  free: {
    products: 20,
    members: 1,
    monthlyOrders: 50,
    pages: 3,
    features: {
      customDomain: false,
      advancedAnalytics: false,
      removeBranding: false,
      blogPages: false,
      prioritySupport: false,
    },
  },
  hobby: {
    products: 200,
    members: 3,
    monthlyOrders: 500,
    pages: 10,
    features: {
      customDomain: true,
      advancedAnalytics: true,
      removeBranding: false,
      blogPages: true,
      prioritySupport: false,
    },
  },
  pro: {
    products: Infinity,
    members: 10,
    monthlyOrders: Infinity,
    pages: Infinity,
    features: {
      customDomain: true,
      advancedAnalytics: true,
      removeBranding: true,
      blogPages: true,
      prioritySupport: true,
    },
  },
}

// Paid-plan pricing, KES per month, billed from the org's wallet credits.
// 'free' has no price entry — it isn't purchasable.
export const PLAN_PRICE_KES: Record<'hobby' | 'pro', number> = {
  hobby: 795,
  pro: 2795,
}

export function planPriceCents(plan: 'hobby' | 'pro'): number {
  return PLAN_PRICE_KES[plan] * 100
}

const RANK: Record<Plan, number> = { free: 0, hobby: 1, pro: 2 }

/** Derive the tier from a store's most-recent-active subscription row. */
export function planFromActiveRow(
  row: { plan: string | null; status: string } | null | undefined,
): Plan {
  if (!row || row.status !== 'active') return 'free'
  if (row.plan === 'pro') return 'pro'
  if (row.plan === 'hobby') return 'hobby'
  return 'free'
}

export interface SubscriptionRow {
  plan: string | null
  status: string
  period_end?: string | null
}

/**
 * The store's effective tier from ALL its subscription rows: the highest plan among rows
 * that are `active` and not past `period_end` (no period_end = no expiry, e.g. an admin
 * grant). Unlike "the latest row", a newer pending/cancelled/expired row cannot mask an
 * active one, and an old row that lapsed cannot keep granting a plan.
 * This is the one place a store's plan is decided; `stores.is_pro` is only a legacy cache.
 */
export function resolvePlan(rows: readonly SubscriptionRow[] | null | undefined, now: Date = new Date()): Plan {
  const row = effectiveSubscription(rows, now)
  return row ? planFromActiveRow({ plan: row.plan, status: 'active' }) : 'free'
}

/**
 * The subscription row that currently grants the store's plan (highest tier among active,
 * unexpired rows; the most recent wins a tie), or null. The billing page shows this row so
 * what it displays matches what resolvePlan enforces.
 */
export function effectiveSubscription<T extends SubscriptionRow>(
  rows: readonly T[] | null | undefined,
  now: Date = new Date(),
): T | null {
  let best: T | null = null
  let bestRank = 0
  for (const row of rows ?? []) {
    if (row.status !== 'active') continue
    if (row.period_end) {
      const end = Date.parse(row.period_end)
      if (Number.isFinite(end) && end <= now.getTime()) continue
    }
    const rank = RANK[planFromActiveRow({ plan: row.plan, status: 'active' })]
    if (rank > bestRank) { best = row; bestRank = rank }
  }
  return best
}

/** True for any paid tier; the "unlocked" state the settings UI shows. */
export function isPaidPlan(plan: Plan): boolean {
  return plan !== 'free'
}

/** True when a finite limit has been reached or exceeded. Infinity is never over. */
export function isOverLimit(count: number, limit: number): boolean {
  return Number.isFinite(limit) && count >= limit
}

export function planHasFeature(plan: Plan, feature: FeatureKey): boolean {
  return PLAN_LIMITS[plan].features[feature]
}

/** Whether `plan` satisfies a gate that requires at least `required`. */
export function planAllowsRequired(plan: Plan, required: 'hobby' | 'pro'): boolean {
  return RANK[plan] >= RANK[required]
}

/** User-facing over-limit message. No dashes (house copy rule). */
export function limitMessage(plan: Plan, noun: string, limit: number): string {
  return `You have reached your ${plan} plan limit of ${limit} ${noun}. Upgrade to add more.`
}
// ── Monthly orders: a soft nudge, never a block ──────────────────────────────
// The order cap is advisory: checkout always works. The store Overview shows a
// notice as a store nears or passes its plan's monthly orders, counted over the
// Nairobi calendar month (UTC+3, no daylight saving).

const NAIROBI_OFFSET_MS = 3 * 60 * 60 * 1000

/** The UTC instant at which the current Nairobi calendar month began. */
export function nairobiMonthStart(now: Date = new Date()): Date {
  const local = new Date(now.getTime() + NAIROBI_OFFSET_MS)
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - NAIROBI_OFFSET_MS)
}

/** Share of the monthly cap at which the Overview starts warning. */
export const ORDER_NUDGE_RATIO = 0.8

export interface OrderNudge {
  level: 'near' | 'over'
  count: number
  limit: number
}

/** Whether this month's order count warrants a notice. Null below 80% and on unlimited plans. */
export function monthlyOrderNudge(plan: Plan, count: number): OrderNudge | null {
  const limit = PLAN_LIMITS[plan].monthlyOrders
  if (!Number.isFinite(limit)) return null
  if (isOverLimit(count, limit)) return { level: 'over', count, limit }
  if (count >= Math.ceil(limit * ORDER_NUDGE_RATIO)) return { level: 'near', count, limit }
  return null
}

const PLAN_LABEL: Record<Plan, string> = { free: 'Free', hobby: 'Hobby', pro: 'Pro' }

/** The plan one step up, or null on Pro. The plan every "upgrade" nudge points to. */
export function nextPlan(plan: Plan): 'hobby' | 'pro' | null {
  if (plan === 'free') return 'hobby'
  if (plan === 'hobby') return 'pro'
  return null
}

/** "KSh 795", "KSh 2,795": prices as the Billing page writes them. */
export function formatPlanPrice(plan: 'hobby' | 'pro'): string {
  return `KSh ${PLAN_PRICE_KES[plan].toLocaleString('en-KE')}`
}

/** "Hobby is KSh 795 a month." For a nudge that should say what upgrading costs. No dashes. */
export function planPriceLine(plan: 'hobby' | 'pro'): string {
  return `${PLAN_LABEL[plan]} is ${formatPlanPrice(plan)} a month.`
}

/** What the next plan gives for monthly orders and what it costs, e.g. "Hobby allows 500 orders a month for KSh 795." */
function nextOrdersLine(plan: Plan): string {
  const next = nextPlan(plan)
  if (!next) return ''
  const limit = PLAN_LIMITS[next].monthlyOrders
  const allows = Number.isFinite(limit)
    ? `allows ${limit.toLocaleString('en-KE')} orders a month`
    : 'has no monthly order limit'
  return ` ${PLAN_LABEL[next]} ${allows} for ${formatPlanPrice(next)}.`
}

/** Copy for the Overview notice. Names the next plan and its price. No dashes. */
export function monthlyOrderMessage(nudge: OrderNudge, plan: Plan): string {
  const name = PLAN_LABEL[plan]
  if (nudge.level === 'near') {
    return `You've had ${nudge.count} of the ${nudge.limit} orders a month in the ${name} plan.${nextOrdersLine(plan)}`
  }
  return `You've had ${nudge.count} orders this month, past the ${nudge.limit} in the ${name} plan. Your checkout still works.${nextOrdersLine(plan)}`
}

// ── Plan ending: a notice before a paid plan runs out and after it lapsed ────
// Plans do not renew by themselves: the owner buys another month in Billing. Without a word
// from us, paid sections would just vanish for visitors on the day the plan ends.

/** Days before the end at which the Overview starts saying the plan is ending. */
export const PLAN_ENDING_DAYS = 7
/** Days after a lapse during which the Overview still says the plan ended. */
export const PLAN_ENDED_DAYS = 30

const DAY_MS = 24 * 60 * 60 * 1000

export interface PlanEndNotice {
  level: 'ending' | 'ended'
  plan: 'hobby' | 'pro'
  /** ISO time the plan ends or ended. */
  at: string
}

/**
 * Whether the store's paid plan is about to run out or just did, from all its subscription rows.
 * `ending`: the plan granting access now ends within PLAN_ENDING_DAYS and no later paid row
 * carries on after it. `ended`: nothing grants a paid plan now, and the latest paid row that
 * ran out did so within PLAN_ENDED_DAYS. Admin grants (no period_end) never end. Null otherwise.
 */
export function planEndNotice(
  rows: readonly SubscriptionRow[] | null | undefined,
  now: Date = new Date(),
): PlanEndNotice | null {
  const t = now.getTime()
  const paid = (rows ?? []).filter((r) => r.plan === 'hobby' || r.plan === 'pro')
  const live = paid.filter((r) => r.status === 'active' && (!r.period_end || Date.parse(r.period_end) > t))
  if (live.length > 0) {
    if (live.some((r) => !r.period_end)) return null
    // The paid plan lasts until the last of the live rows ends (a renewal or a queued switch
    // carries on after the current one), so warn about that date, with the plan that ends it.
    let last = live[0]
    for (const r of live) if (Date.parse(r.period_end!) > Date.parse(last.period_end!)) last = r
    const end = Date.parse(last.period_end!)
    if (!Number.isFinite(end) || end - t > PLAN_ENDING_DAYS * DAY_MS) return null
    return { level: 'ending', plan: last.plan as 'hobby' | 'pro', at: new Date(end).toISOString() }
  }
  let lapsed: SubscriptionRow | null = null
  for (const r of paid) {
    if (r.status !== 'active' && r.status !== 'expired') continue
    if (!r.period_end) continue
    const end = Date.parse(r.period_end)
    if (!Number.isFinite(end) || end > t) continue
    if (!lapsed || end > Date.parse(lapsed.period_end!)) lapsed = r
  }
  if (!lapsed) return null
  const end = Date.parse(lapsed.period_end!)
  if (t - end > PLAN_ENDED_DAYS * DAY_MS) return null
  return { level: 'ended', plan: lapsed.plan as 'hobby' | 'pro', at: new Date(end).toISOString() }
}

/** "22 Dec", in Nairobi time (adds the year when it is not this year's). */
function nairobiDay(iso: string, now: Date): string {
  const d = new Date(iso)
  const year = (x: Date) => new Date(x.getTime() + NAIROBI_OFFSET_MS).getUTCFullYear()
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    ...(year(d) !== year(now) ? { year: 'numeric' } : {}),
    timeZone: 'Africa/Nairobi',
  })
}

/** Copy for the plan ending notice on the Overview. No dashes. */
export function planEndMessage(notice: PlanEndNotice, now: Date = new Date()): string {
  const name = PLAN_LABEL[notice.plan]
  const day = nairobiDay(notice.at, now)
  if (notice.level === 'ending') {
    return `Your ${name} plan ends on ${day}. Renew it in Billing to keep your paid sections and features.`
  }
  return `Your ${name} plan ended on ${day}. Visitors no longer see your paid sections. Renew in Billing to bring them back.`
}
