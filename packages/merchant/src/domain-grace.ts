// Whether a store's custom domain is still served. While a plan that includes custom domains is
// active it is; after that subscription's period ends, for CUSTOM_DOMAIN_GRACE_DAYS more, so a late
// renewal doesn't take the shop offline (owner's decision, 2026-12-04). A row cancelled by an admin
// revoke has no end date, so it gives no grace.
import { planFromActiveRow, planHasFeature, resolvePlan, type SubscriptionRow } from './plans'

export const CUSTOM_DOMAIN_GRACE_DAYS = 3

export function customDomainServed(rows: readonly SubscriptionRow[] | null | undefined, now: Date = new Date()): boolean {
    if (planHasFeature(resolvePlan(rows, now), 'customDomain')) return true
    const graceStart = now.getTime() - CUSTOM_DOMAIN_GRACE_DAYS * 86_400_000
    return (rows ?? []).some((row) => {
        if (row.status !== 'active' && row.status !== 'expired') return false
        if (!planHasFeature(planFromActiveRow({ plan: row.plan, status: 'active' }), 'customDomain')) return false
        const end = row.period_end ? Date.parse(row.period_end) : NaN
        return Number.isFinite(end) && end > graceStart
    })
}
