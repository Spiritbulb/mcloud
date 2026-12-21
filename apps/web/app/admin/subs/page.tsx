import { createClient } from "@mcloud/db/server"
import type { Metadata } from "next"
import SubscriptionsClient from "@/components/subscriptions-client"
import { readAllPages } from "@mcloud/merchant/read-all-pages"

export const metadata: Metadata = {
    title: "Subscriptions — Menengai Cloud Admin",
    robots: { index: false, follow: false },
}

async function getSubscriptions() {
    const supabase = await createClient()
    // Every subscription, paged (one PostgREST read stops at 1000).
    const { data } = await readAllPages((from, to) => supabase
        .from("store_subscriptions")
        .select(`
            id,
            status,
            amount,
            currency,
            created_at,
            provider,
            google_play_order_id,
            stores (
                id,
                name,
                slug,
                is_pro
            )
        `)
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to))

    return (data ?? []).map(row => ({
        ...row,
        created_at: row.created_at ?? "",
        stores: Array.isArray(row.stores) ? row.stores[0] ?? null : row.stores,
    }))
}

export default async function SubscriptionsPage() {
    const subscriptions = await getSubscriptions()
    return (
        <div className="overflow-y-auto flex-1 px-6 md:px-10 py-8">
            <SubscriptionsClient subscriptions={subscriptions} />
        </div>
    )
}
