// Dev-only preview of the org Overview with fixture data, so each state can be checked (and
// screenshotted) without signing in or touching the database. 404s in production.
// ?state= busy (default) | clear | empty | member | error
import { notFound } from "next/navigation"
import { storeSettingsUrl } from "@mcloud/merchant/storefront-url"
import OrgShell from "../../(merchant)/org/[orgSlug]/org-shell"
import OverviewView, { type OverviewData, type OverviewStoreRow } from "../../(merchant)/org/[orgSlug]/(org)/overview-view"
import {
    needsYou,
    salesSummary,
    storeActivity,
    walletRunwayDays,
    type ActiveSub,
    type MoneyInput,
    type OverviewOrder,
} from "../../(merchant)/org/[orgSlug]/(org)/overview-logic"

export const dynamic = "force-dynamic"

const DAY = 86_400_000
const HOUR = 3_600_000
const STATES = ["busy", "clear", "empty", "member", "error"] as const
type State = (typeof STATES)[number]

const ORG = { id: "org-preview", name: "Spiritbulb", slug: "spiritbulb", type: "business" }

const STORES: OverviewStoreRow[] = [
    { id: "s1", name: "spiritb", slug: "spiritb", logo_url: null, icon_url: null, custom_domain: null, plan: "pro", orgSlug: ORG.slug },
    { id: "s2", name: "Munch Hub", slug: "munch-hub", logo_url: null, icon_url: null, custom_domain: "munchhub.co.ke", plan: "free", orgSlug: ORG.slug },
    { id: "s3", name: "Kisumu Feminist Society", slug: "kisumu-feminist-society", logo_url: null, icon_url: null, custom_domain: null, plan: "hobby", orgSlug: ORG.slug },
    { id: "s4", name: "Nuru Notes", slug: "nuru-notes", logo_url: null, icon_url: null, custom_domain: null, plan: "free", orgSlug: ORG.slug },
]
const OTHER_STORES: OverviewStoreRow[] = [
    { id: "o1", name: "Loc'd Essence", slug: "locd-essence", logo_url: null, icon_url: null, custom_domain: "locdessence.com", plan: "pro", orgSlug: "locd" },
]

const iso = (ms: number) => new Date(ms).toISOString()

function order(now: number, o: Partial<OverviewOrder> & { store_id: string }): OverviewOrder {
    return {
        status: "paid",
        fulfillment_status: "fulfilled",
        is_donation: null,
        payment_status: "completed",
        created_at: iso(now - 5 * DAY),
        total: 1000,
        currency: "KES",
        ...o,
    }
}

/** 60 days of settled orders: KES sales in two shops, USD sales in one, KES donations to the NGO. */
function history(now: number): OverviewOrder[] {
    const out: OverviewOrder[] = []
    const shops: [string, string, number][] = [["s1", "KES", 2400], ["s2", "KES", 850], ["s4", "USD", 18]]
    for (const [store_id, currency, price] of shops) {
        for (let i = 0; i < 40; i++) {
            out.push(order(now, {
                store_id,
                currency,
                total: price * (1 + ((i * 37) % 10) / 10),
                created_at: iso(now - (((i * 1.43 + 0.3) % 58) + 0.1) * DAY),
            }))
        }
    }
    for (let i = 0; i < 12; i++) {
        out.push(order(now, {
            store_id: "s3",
            is_donation: "true",
            total: 500 + ((i * 271) % 2000),
            created_at: iso(now - ((i * 4.7 + 0.5) % 55) * DAY),
        }))
    }
    return out
}

/** What needs doing today: 3 to fulfil at Munch Hub, 1 at spiritb, 1 spiritb payment to confirm. */
function open(now: number): OverviewOrder[] {
    return [
        ...[2, 9, 30].map((h) => order(now, { store_id: "s2", fulfillment_status: "unfulfilled", total: 1200, created_at: iso(now - h * HOUR) })),
        order(now, { store_id: "s1", fulfillment_status: null, total: 3400, created_at: iso(now - 20 * HOUR) }),
        order(now, { store_id: "s1", status: "pending", payment_status: "submitted", total: 2600, created_at: iso(now - 3 * HOUR - 10 * 60_000) }),
    ]
}

function fixture(state: State): OverviewData {
    const now = Date.now()
    const stores = state === "empty" ? [] : STORES
    const otherStores = state === "empty" ? [] : OTHER_STORES
    const orders: OverviewOrder[] | null =
        state === "error" ? null : state === "empty" ? [] : state === "clear" ? history(now) : [...history(now), ...open(now)]

    const balanceCents = state === "clear" ? 1_250_000 : state === "empty" ? 300_000 : 200
    const subs: ActiveSub[] = state === "empty" ? [] : [
        { store_id: "s1", plan: "pro", status: "active", period_end: iso(now + (state === "clear" ? 20 * DAY : 3 * DAY - 2 * HOUR)) },
        { store_id: "s3", plan: "hobby", status: "active", period_end: iso(now + 25 * DAY) },
    ]
    const hourlyRatesCents = state === "empty" ? [] : [150, 150]
    const member = state === "member"
    // "error": both the orders and the wallet queries failed.
    const money: MoneyInput = member
        ? { status: "hidden" }
        : state === "error"
            ? { status: "error" }
            : { status: "ok", balanceCents, subs, hourlyRatesCents }

    return {
        now,
        org: { name: ORG.name, slug: ORG.slug },
        firstName: "Bentley",
        canManage: !member,
        needsYou: needsYou(
            {
                orgSlug: ORG.slug,
                stores,
                orders,
                money,
                orderHref: (slug, filter) => storeSettingsUrl(ORG.slug, slug, `/orders?filter=${filter}`),
            },
            now,
        ),
        sales: orders ? salesSummary(orders, now) : null,
        ordersCapped: false,
        activity: orders ? storeActivity(orders, now) : new Map(),
        stores,
        otherStores,
        wallet: money.status === "ok" ? { balanceCents, runwayDays: walletRunwayDays(balanceCents, hourlyRatesCents) } : null,
        walletError: money.status === "error",
        servers: state === "empty" ? null : { running: 2, stopped: 1 },
    }
}

export default async function DevOrgOverviewPage({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
    if (process.env.NODE_ENV === "production") notFound()
    const raw = (await searchParams).state
    const state: State = STATES.find((s) => s === raw) ?? "busy"
    return (
        <OrgShell org={ORG} user={{ name: "Bentley Preview", email: "preview@example.com" }} orgSlug={ORG.slug}>
            <OverviewView data={fixture(state)} />
        </OrgShell>
    )
}
