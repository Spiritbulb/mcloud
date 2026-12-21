import { isPaidPlan } from '@mcloud/merchant/plans'
import { getStorePlans } from '@mcloud/merchant/plans-server'
import { createClient } from "@mcloud/db/server"
import type { Metadata } from "next"
import StoresClient from "@/components/admin/stores-client"
import { readAllPages } from "@mcloud/merchant/read-all-pages"

export const metadata: Metadata = {
    title: "Stores — Menengai Cloud Admin",
    robots: { index: false, follow: false },
}

async function getStores() {
    const supabase = await createClient()
    // Every store, paged (one PostgREST read stops at 1000).
    const { data } = await readAllPages((from, to) => supabase
        .from("stores")
        .select(`
            id, name, slug, logo_url, icon_url, is_pro, is_active,
            pro_since, pro_expires_at, owner_id, currency, created_at,
            users!stores_owner_id_fkey ( name, email )
        `)
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to))

    // The flag can drift from the subscription rows; show what the app actually enforces.
    const plans = await getStorePlans((data ?? []).map((r) => r.id))

    return (data ?? []).map(row => ({
        ...row,
        created_at: row.created_at ?? "",
        is_pro: isPaidPlan(plans.get(row.id) ?? 'free'),
        owner: Array.isArray(row.users) ? row.users[0] ?? null : row.users,
    }))
}

export default async function StoresPage() {
    const stores = await getStores()
    return (
        <div className="overflow-y-auto flex-1 px-6 md:px-10 py-8">
            <StoresClient stores={stores} />
        </div>
    )
}
