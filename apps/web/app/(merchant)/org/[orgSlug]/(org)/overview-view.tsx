// The org Overview, presentational only: everything it shows arrives in one OverviewData, so the
// page and the /dev-ui/org-overview fixture render the same thing. Server-safe (no 'use client').
import Link from 'next/link'
import type { Plan } from '@mcloud/merchant/plans'
import { storefrontDisplayUrl, storefrontUrl, storeSettingsUrl } from '@mcloud/merchant/storefront-url'
import { AttentionList } from '@mcloud/ui/kit/attention-list'
import { Avatar } from '@mcloud/ui/kit/avatar'
import { Badge } from '@mcloud/ui/kit/badge'
import { buttonClass } from '@mcloud/ui/kit/button'
import { EmptyState } from '@mcloud/ui/kit/empty-state'
import { Icon } from '@mcloud/ui/kit/icon'
import { Notice } from '@mcloud/ui/kit/notice'
import { PageHeader } from '@mcloud/ui/kit/page-header'
import { Panel } from '@mcloud/ui/kit/panel'
import { Sparkline } from '@mcloud/ui/kit/sparkline'
import { Delta } from '@mcloud/ui/kit/stat-strip'
import { percentChange } from '@mcloud/ui/kit/ui-logic'
import { formatMoney, type CurrencyRevenue } from '@/app/admin/dashboard-logic'
import { PlanBadge } from './plan-badge'
import { ORDER_CAP, type NeedsYouItem, type SalesSummary, type StoreActivity } from './overview-logic'

export type OverviewStoreRow = {
    id: string
    name: string
    slug: string
    logo_url: string | null
    icon_url: string | null
    custom_domain: string | null
    plan: Plan
    orgSlug: string
}

export type OverviewData = {
    /** Render time in ms; passed in so the view is deterministic (and previewable with fixtures). */
    now: number
    org: { name: string; slug: string }
    firstName: string
    canManage: boolean
    needsYou: { items: NeedsYouItem[]; complete: boolean }
    /** null = the orders query failed. */
    sales: SalesSummary | null
    ordersCapped: boolean
    /** Empty when orders failed. */
    activity: Map<string, StoreActivity>
    stores: OverviewStoreRow[]
    otherStores: OverviewStoreRow[]
    /** null for members or on error. */
    wallet: { balanceCents: number; runwayDays: number | null } | null
    /** The viewer can manage but the wallet failed to load: the panel says so instead of disappearing. */
    walletError: boolean
    /** null when the org has no servers. */
    servers: { running: number; stopped: number } | null
}

const NAIROBI_HOUR = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Nairobi', hour: 'numeric', hourCycle: 'h23' })

function timeOfDay(now: number): 'morning' | 'afternoon' | 'evening' {
    const h = Number(NAIROBI_HOUR.format(now))
    return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'
}

export default function OverviewView({ data: d }: { data: OverviewData }) {
    const n = d.needsYou.items.length
    const base = `/org/${d.org.slug}`
    const runway = d.wallet?.runwayDays ?? null
    const clearMessage =
        runway === null ? 'All clear — nothing needs you.' : `All clear — nothing needs you. Wallet covers ${runwayPhrase(runway)} of servers.`

    return (
        <div className="space-y-6">
            <PageHeader
                title={d.org.name}
                description={
                    <>
                        <span className="block">{`Good ${timeOfDay(d.now)}, ${d.firstName}`}</span>
                        {n > 0 && (
                            <span className="mt-0.5 block font-medium text-amber-800 dark:text-amber-300">
                                {`${n} thing${n === 1 ? '' : 's'} need${n === 1 ? 's' : ''} you`}
                            </span>
                        )}
                    </>
                }
                actions={d.canManage && (
                    <Link href={`${base}/stores?new=1`} className={buttonClass('primary')}>
                        <Icon name="add" size={16} />
                        New store
                    </Link>
                )}
            />

            <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                <div className="min-w-0 space-y-6">
                    {/* AttentionList is the labelled "Needs you" region; this wrapper only stacks it with the notice. */}
                    <div className="space-y-3">
                        {!d.needsYou.complete && (
                            <Notice tone="warning">Some of this couldn&apos;t load, so this list may be incomplete.</Notice>
                        )}
                        {/* An incomplete list never says "All clear": with nothing to show it shows only the notice. */}
                        {(d.needsYou.complete || n > 0) && (
                            <AttentionList title="Needs you" items={d.needsYou.items} clearMessage={clearMessage} />
                        )}
                    </div>

                    {d.stores.length > 0 && <SalesPanel sales={d.sales} capped={d.ordersCapped} />}

                    <Panel
                        title="Stores"
                        action={d.stores.length > 0 ? <Link href={`${base}/stores`} className="text-primary hover:underline">All stores</Link> : undefined}
                        flush
                    >
                        {d.stores.length === 0 ? (
                            <EmptyState
                                icon="storefront"
                                title="No stores yet"
                                description="A store is a site with its own products, orders and domain."
                                action={d.canManage && <Link href={`${base}/stores?new=1`} className={buttonClass('primary', 'sm')}>Create a store</Link>}
                            />
                        ) : (
                            <ul className="divide-y divide-border">
                                {d.stores.map((s) => (
                                    <StoreRow key={s.id} store={s} activity={d.activity.get(s.id)} ordersLoaded={d.sales !== null} />
                                ))}
                            </ul>
                        )}
                    </Panel>

                    {d.otherStores.length > 0 && (
                        <Panel title="Also managing" description="Stores you manage in other organizations" flush>
                            <ul className="divide-y divide-border">
                                {d.otherStores.map((s) => (
                                    <StoreRow key={s.id} store={s} />
                                ))}
                            </ul>
                        </Panel>
                    )}
                </div>

                {(d.wallet || d.walletError || d.servers) && (
                    <div className="min-w-0 space-y-6">
                        {(d.wallet || d.walletError) && (
                            <Panel title="Wallet" action={<Link href={`${base}/billing`} className="text-primary hover:underline">Billing</Link>}>
                                {d.wallet ? (
                                    <>
                                        <p className="text-2xl font-semibold tracking-tight text-foreground tabular-nums">
                                            {formatMoney(d.wallet.balanceCents / 100, 'KES')}
                                        </p>
                                        {d.wallet.runwayDays !== null && (
                                            <p className="mt-1 text-[13px] text-muted-foreground">{`Covers ${runwayPhrase(d.wallet.runwayDays)} of servers`}</p>
                                        )}
                                    </>
                                ) : (
                                    <p className="text-[14px] text-muted-foreground">Couldn&apos;t load the wallet.</p>
                                )}
                            </Panel>
                        )}
                        {d.servers && (
                            <Panel title="Servers" action={<Link href={`${base}/servers`} className="text-primary hover:underline">View</Link>}>
                                <p className="text-[14px] text-foreground tabular-nums">
                                    {d.servers.running} running · {d.servers.stopped} stopped
                                </p>
                            </Panel>
                        )}
                    </div>
                )}
            </div>
        </div>
    )
}

/** "less than a day" or "about N days": how long the wallet lasts at current server usage. */
function runwayPhrase(days: number): string {
    const whole = Math.floor(days)
    if (whole < 1) return 'less than a day'
    return `about ${whole} day${whole === 1 ? '' : 's'}`
}

function SalesPanel({ sales, capped }: { sales: SalesSummary | null; capped: boolean }) {
    return (
        <div className="space-y-2">
            <Panel title="Sales · last 30 days" description="Compared with the 30 days before">
                {sales === null ? (
                    <p className="text-[14px] text-muted-foreground">Couldn&apos;t load sales.</p>
                ) : sales.sales.length === 0 && sales.donations.length === 0 ? (
                    <p className="text-[14px] text-muted-foreground">No sales in the last 30 days.</p>
                ) : (
                    <div className="space-y-6">
                        {sales.sales.map((r) => (
                            <CurrencySales key={r.currency} r={r} />
                        ))}
                        {sales.donations.length > 0 && (
                            <ul className={sales.sales.length > 0 ? 'space-y-1 border-t border-border pt-4' : 'space-y-1'}>
                                {sales.donations.map((dn) => (
                                    <li key={dn.currency} className="flex items-center gap-2 text-[14px] text-foreground">
                                        <Icon name="volunteer_activism" size={16} className="text-muted-foreground" />
                                        <span className="font-medium tabular-nums">{formatMoney(dn.last30, dn.currency)} donations</span>
                                        <span className="text-[13px] text-muted-foreground tabular-nums">
                                            · {dn.count30.toLocaleString()} gift{dn.count30 === 1 ? '' : 's'}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                )}
            </Panel>
            {capped && (
                <p className="text-[13px] text-muted-foreground">{`Showing the most recent ${ORDER_CAP.toLocaleString('en-US')} orders; totals may be understated.`}</p>
            )}
        </div>
    )
}

/** One currency's block, the admin dashboard's RevenuePanel without its own card. Currencies are never summed. */
function CurrencySales({ r }: { r: CurrencyRevenue }) {
    return (
        <div>
            <p className="text-[13px] text-muted-foreground">{r.currency}</p>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-2">
                <p className="text-3xl font-semibold tracking-tight text-foreground tabular-nums">{formatMoney(r.last30, r.currency)}</p>
                <Delta pct={percentChange(r.last30, r.prev30)} />
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-4 text-[14px]">
                <div>
                    <dt className="text-[13px] text-muted-foreground">Orders</dt>
                    <dd className="mt-0.5 flex items-baseline gap-1.5 font-medium text-foreground tabular-nums">
                        {r.orders30.toLocaleString()}
                        <Delta pct={percentChange(r.orders30, r.ordersPrev30)} />
                    </dd>
                </div>
                <div>
                    <dt className="text-[13px] text-muted-foreground">Last 7 days</dt>
                    <dd className="mt-0.5 font-medium text-foreground tabular-nums">{formatMoney(r.last7, r.currency)}</dd>
                </div>
            </dl>
            <div className="mt-4 text-[rgb(var(--brand))]">
                <Sparkline values={r.daily} label={`Daily ${r.currency} sales, last ${r.daily.length} days`} height={56} />
            </div>
        </div>
    )
}

/**
 * A store with its links. `activity` and `ordersLoaded` are for the org's own stores; other-org stores
 * pass neither and show no sales line (their orders are not loaded).
 */
function StoreRow({ store: s, activity, ordersLoaded }: { store: OverviewStoreRow; activity?: StoreActivity; ordersLoaded?: boolean }) {
    const open = activity?.openOrders ?? 0
    return (
        <li className="flex items-start gap-3 px-4 py-3">
            <Avatar name={s.name} src={s.icon_url ?? s.logo_url} />
            <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="min-w-0 truncate text-[14px] font-medium text-foreground">{s.name}</span>
                    {open > 0 && <Badge tone="warning">{`${open} open`}</Badge>}
                    {s.plan !== 'free' && <PlanBadge plan={s.plan} />}
                </div>
                <p className="truncate text-[13px] text-muted-foreground">{storefrontDisplayUrl(s.slug, s.custom_domain)}</p>
                {ordersLoaded && (
                    <p className="mt-0.5 text-[13px] text-muted-foreground tabular-nums">
                        {activity && activity.sales30 > 0
                            ? `${formatMoney(activity.sales30, activity.currency ?? 'KES')} in 30 days`
                            : 'No sales in 30 days'}
                    </p>
                )}
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
                <a
                    href={storefrontUrl(s.slug, s.custom_domain)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={buttonClass('ghost', 'sm')}
                    aria-label={`Visit ${s.name}`}
                >
                    Visit
                </a>
                <a href={storeSettingsUrl(s.orgSlug, s.slug)} className={buttonClass('secondary', 'sm')} aria-label={`Manage ${s.name}`}>
                    Manage
                </a>
            </div>
        </li>
    )
}
