// What a store sold through Reach, for its Home page. Read only and store-scoped: Reach orders
// belong to the marketplace store, so the store's share is read from its own vendor payouts
// (the seller's prices, not Reach's markup or fees), dated by the linked order's created_at.
// No buyer data, no other vendor's lines. The web never changes a Reach order.

import { readAllPages } from './read-all-pages'

const WEEK_MS = 7 * 86_400_000

/** Payout states that mean the shopper paid. `held`: paid, not yet marked delivered. */
const SOLD = ['held', 'released', 'paid_out'] as const

export type PayoutRow = { amount_kes: number; status: string; order_created_at: string | null }

export type ReachSummary = {
    /** The seller's share of this week's paid Reach orders, in KES. */
    weekKes: number
    weekOrders: number
    /** Paid Reach orders not yet marked delivered (any date). */
    toDeliver: number
    /** Paid Reach orders ever. */
    everSold: number
}

export type ReachHome = ReachSummary & {
    listed: boolean
    approvalStatus: string
    payoutPhoneSet: boolean
    /** The store's Reach area, its "town" on Home. */
    areaName: string | null
}

export function summarizeReachPayouts(rows: readonly PayoutRow[], now: Date): ReachSummary {
    const since = now.getTime() - WEEK_MS
    const out: ReachSummary = { weekKes: 0, weekOrders: 0, toDeliver: 0, everSold: 0 }
    for (const r of rows) {
        if (!(SOLD as readonly string[]).includes(r.status)) continue
        out.everSold += 1
        if (r.status === 'held') out.toDeliver += 1
        if (r.order_created_at && Date.parse(r.order_created_at) >= since) {
            out.weekKes += Number(r.amount_kes) || 0
            out.weekOrders += 1
        }
    }
    return out
}

type Db = any

/**
 * The store's Reach numbers for Home, or null when it has never listed on Reach (no query beyond
 * its vendor row) or when they could not be read: Home then says nothing about Reach rather than
 * telling a seller they sold nothing there.
 */
export async function loadReachSummary(db: Db, storeId: string, now: Date): Promise<ReachHome | null> {
    const { data: vendor, error: vErr } = await db
        .from('reach_vendors')
        .select('id, listed, listed_at, approval_status, payout_phone, area_id')
        .eq('store_id', storeId)
        .maybeSingle()
    if (vErr) console.error('[reach summary] vendor', vErr)
    if (!vendor || (!vendor.listed && !vendor.listed_at)) return null

    const [payouts, area] = await Promise.all([
        // Paged: a busy vendor has more payout rows than one PostgREST read returns (1000).
        readAllPages((from, to) => db
            .from('reach_vendor_payouts')
            // Only paid orders: the Reach store can refund or cancel an order without moving its
            // payout rows (the vendor earnings route applies the same rule).
            .select('id, amount_kes, status, order:orders!inner(created_at, status)')
            .eq('vendor_id', vendor.id)
            .in('status', [...SOLD])
            .eq('order.status', 'paid')
            .order('id')
            .range(from, to)),
        vendor.area_id
            ? db.from('reach_areas').select('name').eq('id', vendor.area_id).maybeSingle()
            : Promise.resolve({ data: null, error: null }),
    ])
    if (payouts.error) {
        console.error('[reach summary] payouts', payouts.error)
        return null
    }

    const rows: PayoutRow[] = payouts.data.map((p: any) => {
        const order = Array.isArray(p.order) ? p.order[0] : p.order
        return { amount_kes: p.amount_kes, status: p.status, order_created_at: order?.created_at ?? null }
    })
    return {
        ...summarizeReachPayouts(rows, now),
        listed: !!vendor.listed,
        approvalStatus: vendor.approval_status ?? 'draft',
        payoutPhoneSet: !!vendor.payout_phone,
        areaName: area?.data?.name ?? null,
    }
}
