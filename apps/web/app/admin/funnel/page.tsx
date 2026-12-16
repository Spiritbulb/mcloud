import type { Metadata } from "next"
import { reachDb } from "@/lib/reach/db"
import {
    FUNNEL_DAYS,
    PAID_ORDER_STATUSES,
    PAID_PLAN_STATUSES,
    PAYMENT_PROVIDERS,
    SOLD_PAYOUT_STATUSES,
    buildFunnel,
    type FunnelStore,
} from "./funnel-logic"
import FunnelView from "./funnel-view"

export const metadata: Metadata = {
    title: "Store funnel — Menengai Cloud Admin",
    robots: { index: false, follow: false },
}

// Always live, like the overview.
export const dynamic = "force-dynamic"

const DAY_MS = 86_400_000
/** Most stores one funnel reads; flagged in the UI if reached. */
const STORE_CAP = 1000
/** Stores per `in (...)` query, small enough that one query stays under PostgREST's row limit. */
const CHUNK = 20
/** PostgREST's default max rows per response. A chunk that returns this many is re-read per store. */
const ROW_LIMIT = 1000

// Untyped service-role client: start_page_visits and the reach_* tables are newer than the
// generated DB types. Admin-only page; the admin layout checks users.role before rendering it.
type Db = Awaited<ReturnType<typeof reachDb>>
type Filter = (query: Db) => Db

function chunks<T>(items: readonly T[], size: number): T[][] {
    const out: T[][] = []
    for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
    return out
}

/**
 * Ids of the given stores that have at least one row in `table` matching `filter`, read by the
 * table's `store_id` column. One query per chunk of stores; a chunk that hits the row limit is
 * read again one store at a time with limit 1, so a busy store never hides a quiet one.
 */
async function storesWithRows(db: Db, table: string, storeIds: readonly string[], filter: Filter): Promise<Set<string>> {
    const found = new Set<string>()
    await Promise.all(chunks(storeIds, CHUNK).map(async (chunk) => {
        const { data, error } = await filter(db.from(table).select("store_id").in("store_id", chunk)).limit(ROW_LIMIT)
        if (error) throw new Error(`[funnel] ${table}: ${error.message}`)
        const rows: { store_id: string }[] = data ?? []
        if (rows.length < ROW_LIMIT) {
            for (const r of rows) found.add(r.store_id)
            return
        }
        await Promise.all(chunk.map(async (id) => {
            const one = await filter(db.from(table).select("store_id").eq("store_id", id)).limit(1)
            if (one.error) throw new Error(`[funnel] ${table}: ${one.error.message}`)
            if ((one.data ?? []).length > 0) found.add(id)
        }))
    }))
    return found
}

/** Stores whose products sold through Reach (paid Reach orders; those orders belong to the marketplace store). */
async function storesWithReachSales(db: Db, storeIds: readonly string[]): Promise<Set<string>> {
    const vendorStore = new Map<string, string>()
    for (const chunk of chunks(storeIds, CHUNK)) {
        const { data, error } = await db.from("reach_vendors").select("id, store_id").in("store_id", chunk)
        if (error) throw new Error(`[funnel] reach_vendors: ${error.message}`)
        for (const v of data ?? []) if (v.store_id) vendorStore.set(v.id, v.store_id)
    }
    const found = new Set<string>()
    for (const chunk of chunks([...vendorStore.keys()], CHUNK)) {
        const { data, error } = await db
            .from("reach_vendor_payouts")
            .select("vendor_id, order:orders!inner(status)")
            .in("vendor_id", chunk)
            .in("status", [...SOLD_PAYOUT_STATUSES])
            .eq("order.status", "paid")
            .limit(ROW_LIMIT)
        if (error) throw new Error(`[funnel] reach_vendor_payouts: ${error.message}`)
        for (const p of data ?? []) {
            const store = vendorStore.get(p.vendor_id)
            if (store) found.add(store)
        }
    }
    return found
}

/** People whose first visit to /start falls in the window, or null before the table exists. */
async function startVisits(db: Db, since: string): Promise<number | null> {
    const { count, error } = await db
        .from("start_page_visits")
        .select("user_id", { count: "exact", head: true })
        .gte("first_seen_at", since)
    if (error) {
        if (error.code !== "42P01" && error.code !== "PGRST205") console.error("[funnel] start_page_visits", error.message)
        return null
    }
    return count ?? 0
}

async function getFunnel() {
    const db = await reachDb()
    const since = new Date(Date.now() - FUNNEL_DAYS * DAY_MS).toISOString()

    const [visits, storesRes] = await Promise.all([
        startVisits(db, since),
        db.from("stores").select("id, settings").gte("created_at", since).order("created_at", { ascending: false }).limit(STORE_CAP),
    ])
    if (storesRes.error) throw new Error(`[funnel] stores: ${storesRes.error.message}`)
    const stores: FunnelStore[] = storesRes.data ?? []
    const ids = stores.map((s) => s.id)

    const [withProduct, withPayments, withVisit, withOwnOrder, withReachSale, withPaidPlan] = await Promise.all([
        storesWithRows(db, "products", ids, (q) => q),
        storesWithRows(db, "store_integrations", ids, (q) => q.eq("is_active", true).in("provider", [...PAYMENT_PROVIDERS])),
        storesWithRows(db, "store_analytics", ids, (q) => q.eq("event", "view")),
        storesWithRows(db, "orders", ids, (q) => q.in("status", [...PAID_ORDER_STATUSES])),
        storesWithReachSales(db, ids),
        storesWithRows(db, "store_subscriptions", ids, (q) => q.in("status", [...PAID_PLAN_STATUSES])),
    ])

    return {
        steps: buildFunnel({
            startVisits: visits,
            stores,
            withProduct,
            withPayments,
            withVisit,
            withOrder: new Set([...withOwnOrder, ...withReachSale]),
            withPaidPlan,
        }),
        capped: stores.length >= STORE_CAP,
    }
}

export default async function FunnelPage() {
    const { steps, capped } = await getFunnel()
    return (
        <div className="overflow-y-auto flex-1 px-6 md:px-10 py-8">
            <FunnelView steps={steps} days={FUNNEL_DAYS} capped={capped} />
        </div>
    )
}
