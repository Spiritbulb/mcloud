import type { Metadata } from "next"
import { getSession } from "@mcloud/auth/server"
import { getReachRecipientIds, getSelfStatus } from "./data"
import PromotionsClient from "./promotions-client"

export const metadata: Metadata = {
    title: "Reach promotions — Menengai Cloud Admin",
    robots: { index: false, follow: false },
}

export const dynamic = "force-dynamic"

export default async function ReachPromotionsPage() {
    const session = await getSession()
    const [ids, self] = await Promise.all([
        getReachRecipientIds(),
        session?.user ? getSelfStatus(session.user.id) : Promise.resolve({ hasToken: false, optedOut: false }),
    ])
    // Only the count crosses to the browser, never the ids.
    return (
        <div className="overflow-y-auto flex-1 px-6 md:px-10 py-8">
            <PromotionsClient recipients={ids.length} self={self} />
        </div>
    )
}
