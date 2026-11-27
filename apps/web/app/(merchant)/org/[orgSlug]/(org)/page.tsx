import { redirect, notFound } from 'next/navigation'
import type { Plan } from '@mcloud/merchant/plans'
import { getStorePlans } from '@mcloud/merchant/plans-server'
import { storeSettingsUrl } from '@mcloud/merchant/storefront-url'
import { getSession } from '@mcloud/auth/server'
import { loginUrlWithReturn } from '@mcloud/auth/routes'
import { createClient } from '@mcloud/db/server'
import { getWalletBalanceCents } from '@/lib/wallet'
import { loadMembership, loadOrg, type OrgRow } from '../load-org'
import OverviewView, { type OverviewData, type OverviewStoreRow } from './overview-view'
import {
    ORDER_CAP,
    needsYou,
    salesSummary,
    storeActivity,
    walletRunwayDays,
    type ActiveSub,
    type MoneyInput,
    type OverviewOrder,
} from './overview-logic'

const DAY_MS = 86_400_000
const ORDER_WINDOW_MS = 60 * DAY_MS

type Supabase = Awaited<ReturnType<typeof createClient>>

type StoreBase = {
    id: string
    name: string
    slug: string
    logo_url: string | null
    icon_url: string | null
    custom_domain: string | null
}

/** Supabase types a to-one embed as an object, but it can arrive as an array: take the first. */
function one<T>(v: T | T[] | null | undefined): T | null {
    return Array.isArray(v) ? (v[0] ?? null) : (v ?? null)
}

type OtherStoreEmbed = StoreBase & { org_id: string | null; org: { slug: string } | { slug: string }[] | null }

/** Stores the user owns/admins in other orgs (the org's own stores are listed separately). */
function otherOrgStores(
    rows: { store: OtherStoreEmbed | OtherStoreEmbed[] | null }[],
    orgId: string,
): (StoreBase & { orgSlug: string | null })[] {
    const out: (StoreBase & { orgSlug: string | null })[] = []
    for (const row of rows) {
        const s = one(row.store)
        if (!s || s.org_id === orgId) continue
        out.push({
            id: s.id,
            name: s.name,
            slug: s.slug,
            logo_url: s.logo_url,
            icon_url: s.icon_url,
            custom_domain: s.custom_domain,
            orgSlug: one(s.org)?.slug ?? null,
        })
    }
    return out
}

/**
 * Wallet balance, renewals and billable servers: owners/admins only (callers must not call this for
 * members). Any failure degrades to {status:'error'} rather than failing the page.
 */
async function loadMoney(supabase: Supabase, orgId: string, storeIds: string[]): Promise<MoneyInput> {
    try {
        const [balanceCents, subs, billing] = await Promise.all([
            getWalletBalanceCents(orgId),
            storeIds.length === 0
                ? Promise.resolve({ data: [] as ActiveSub[], error: null })
                : supabase
                    .from('store_subscriptions')
                    .select('store_id, plan, status, period_end')
                    .eq('status', 'active')
                    .in('store_id', storeIds),
            // Same filter as listBillableServers(), scoped to this org.
            supabase
                .from('server_billing')
                .select('hourly_rate_cents, servers!inner(state)')
                .eq('org_id', orgId)
                .is('suspended_at', null)
                .eq('servers.state', 'started'),
        ])
        if (subs.error) throw new Error(`store_subscriptions: ${subs.error.message}`)
        if (billing.error) throw new Error(`server_billing: ${billing.error.message}`)
        return {
            status: 'ok',
            balanceCents,
            subs: subs.data ?? [],
            hourlyRatesCents: (billing.data ?? []).map((b) => b.hourly_rate_cents),
        }
    } catch (err) {
        console.error('[org overview] loading wallet/renewals failed', err)
        return { status: 'error' }
    }
}

/** The org's own orders from the last 60 days, newest first, capped. null when the query fails. */
async function loadOrders(supabase: Supabase, storeIds: string[], now: number): Promise<OverviewOrder[] | null> {
    if (storeIds.length === 0) return []
    try {
        const { data, error } = await supabase
            .from('orders')
            .select('store_id, status, fulfillment_status, total, currency, created_at, is_donation:metadata->>isDonation, payment_status:metadata->>payment_status')
            .in('store_id', storeIds)
            .gte('created_at', new Date(now - ORDER_WINDOW_MS).toISOString())
            .order('created_at', { ascending: false })
            .limit(ORDER_CAP)
        if (error) throw new Error(error.message)
        return data ?? []
    } catch (err) {
        console.error('[org overview] loading orders failed', err)
        return null
    }
}

/** Plans only drive badges, so a failure shows every store as free instead of failing the page. */
async function loadPlans(storeIds: string[]): Promise<Map<string, Plan>> {
    try {
        return await getStorePlans(storeIds)
    } catch (err) {
        console.error('[org overview] loading store plans failed', err)
        return new Map()
    }
}

async function loadOverview(org: OrgRow, userId: string, sessionName: string | null | undefined, role: string): Promise<OverviewData> {
    const now = Date.now()
    const canManage = role === 'owner' || role === 'admin'
    const supabase = await createClient()

    const [{ data: userRow }, storesRes, { data: memberships }, { data: servers }] = await Promise.all([
        supabase.from('users').select('name').eq('id', userId).maybeSingle(),
        supabase
            .from('stores')
            .select('id, name, slug, logo_url, icon_url, custom_domain, currency, type')
            .eq('org_id', org.id)
            .order('created_at', { ascending: false }),
        supabase
            .from('store_members')
            .select('store:stores(id, name, slug, logo_url, icon_url, custom_domain, org_id, org:orgs(slug))')
            .eq('user_id', userId)
            .in('role', ['owner', 'admin']),
        supabase.from('servers').select('id, state').eq('org_id', org.id),
    ])
    if (storesRes.error) throw new Error(`Loading stores for org "${org.slug}" failed: ${storesRes.error.message}`)

    const stores = storesRes.data ?? []
    const storeIds = stores.map((s) => s.id)
    const others = otherOrgStores(memberships ?? [], org.id)

    const [plans, orders, money] = await Promise.all([
        loadPlans([...storeIds, ...others.map((s) => s.id)]),
        loadOrders(supabase, storeIds, now),
        canManage ? loadMoney(supabase, org.id, storeIds) : Promise.resolve<MoneyInput>({ status: 'hidden' }),
    ])

    const toRow = (s: StoreBase, orgSlug: string): OverviewStoreRow => ({
        id: s.id,
        name: s.name,
        slug: s.slug,
        logo_url: s.logo_url,
        icon_url: s.icon_url,
        custom_domain: s.custom_domain,
        plan: plans.get(s.id) ?? 'free',
        orgSlug,
    })

    const serverList = servers ?? []
    const running = serverList.filter((s) => s.state === 'started').length

    return {
        now,
        org: { name: org.name, slug: org.slug },
        firstName: (userRow?.name || sessionName || 'there').split(' ')[0],
        canManage,
        needsYou: needsYou(
            {
                orgSlug: org.slug,
                stores,
                orders,
                money,
                orderHref: (slug, filter) => `${storeSettingsUrl(org.slug, slug, '/orders')}?filter=${filter}`,
            },
            now,
        ),
        sales: orders ? salesSummary(orders, now) : null,
        ordersCapped: orders !== null && orders.length >= ORDER_CAP,
        activity: orders ? storeActivity(orders, now) : new Map(),
        stores: stores.map((s) => toRow(s, org.slug)),
        otherStores: others.map((s) => toRow(s, s.orgSlug ?? org.slug)),
        wallet: money.status === 'ok'
            ? { balanceCents: money.balanceCents, runwayDays: walletRunwayDays(money.balanceCents, money.hourlyRatesCents) }
            : null,
        servers: serverList.length > 0 ? { running, stopped: serverList.length - running } : null,
    }
}

export default async function OrgHomePage({
    params,
}: {
    params: Promise<{ orgSlug: string }>
}) {
    const { orgSlug } = await params
    const session = await getSession()
    if (!session?.user) redirect(loginUrlWithReturn(`/org/${orgSlug}`))

    // The client is service-role: the membership check below is the authorization.
    const org = await loadOrg(orgSlug)
    if (!org) notFound()
    const membership = await loadMembership(org.id, session.user.id)
    if (!membership) notFound()

    const data = await loadOverview(org, session.user.id, session.user.name, membership.role)
    return <OverviewView data={data} />
}
