// This week's takings on the store's own site, for Home's sentence. Pure.
import { isSale } from './order-rules'

const WEEK_MS = 7 * 86_400_000

/** Paid orders created in the last 7×24 hours: their total and count. */
export function weekSales(
    orders: readonly { total: number | null; status: string; created_at: string | null }[],
    now: Date,
): { total: number; orders: number } {
    const since = now.getTime() - WEEK_MS
    let total = 0
    let count = 0
    for (const o of orders) {
        if (!isSale(o) || !o.created_at || Date.parse(o.created_at) < since) continue
        total += Number(o.total) || 0
        count += 1
    }
    return { total, orders: count }
}
