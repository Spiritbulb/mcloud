// Wording and numbers for the store Overview (settings-home-client.tsx). Pure, tested in
// overview-logic.test.ts.

export function formatCurrency(n: number, currency: string): string {
    return new Intl.NumberFormat('en-KE', { style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(n)
}

/**
 * The line under Revenue for money in orders that aren't marked paid ("KES 3,180 pending in 2 orders"),
 * or null when there is none. Revenue counts paid orders only; this keeps the rest visible so the
 * merchant settles each one (mark paid or cancel) instead of it inflating the headline.
 */
export function pendingRevenueHint(amount: number | undefined, orders: number | undefined, currency: string): string | null {
    if (!amount || !orders) return null
    return `${formatCurrency(amount, currency)} pending in ${orders} order${orders === 1 ? '' : 's'}`
}

/**
 * Share of views that reached a later funnel step, as "12.5%". Measured against the top of the
 * funnel (not the previous step) and clamped, so a later step larger than an earlier one can't
 * read as more than 100%. Null when there were no views.
 */
export function funnelRate(step: number, views: number): string | null {
    if (!views) return null
    return `${Math.min(100, (step / views) * 100).toFixed(1)}%`
}

export function overviewHeadline(name: string, hasMoney: boolean): string {
    return hasMoney ? `${name} is making money.` : `${name} is ready to sell.`
}

export function overviewSummary({ revenue, currency }: { revenue: number; currency: string }): string {
    if (revenue > 0) return `You've earned ${formatCurrency(revenue, currency)} so far. Keep the momentum going.`
    return 'Add a product, share your link, and take your first order today. We handle the hosting, SSL, and uptime.'
}
