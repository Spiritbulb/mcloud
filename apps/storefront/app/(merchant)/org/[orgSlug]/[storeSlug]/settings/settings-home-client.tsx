'use client'

// Home: what happened this week in one sentence, what needs the seller, and how to grow. Data comes
// from the server render (getStoreOverview); when it could not, the page fetches it. Every word is
// in home-logic.ts.

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import type { OrderNudge, Plan } from '@mcloud/merchant/plans'
import type { ReachHome } from '@mcloud/merchant/reach-sales'
import { storefrontDisplayUrl, storefrontUrl, openExternal } from '@mcloud/merchant/storefront-url'
import { Status } from '@mcloud/ui/kit/badge'
import { Button, buttonClass } from '@mcloud/ui/kit/button'
import { Icon } from '@mcloud/ui/kit/icon'
import { LoadError } from '@mcloud/ui/kit/load-error'
import { Panel } from '@mcloud/ui/kit/panel'
import { Row } from '@mcloud/ui/kit/reach/row'
import { Section } from '@mcloud/ui/kit/reach/section'
import { Sentence } from '@mcloud/ui/kit/reach/sentence'
import { Skeleton } from '@mcloud/ui/kit/skeleton'
import { reachLinks } from '@/lib/reach-links'
import { updateSetupChecklist } from '@/lib/admin/setup-checklist-actions'
import { firstOrderBanner, greeting, hasSold, todoRows, weekSentence, type HomeLinks } from './home-logic'
import { SetupChecklist } from './setup-checklist'
import { checklistSteps, parseChecklistState } from './setup-checklist-logic'

type HomeStore = {
    id: string
    name: string
    slug: string
    logo_url?: string
    active: boolean
    product_count: number
    order_count: number
    revenue_total: number
    currency: string
    plan?: Plan
    payments_enabled?: boolean
    custom_domain?: string | null
    delivery_zone_count?: number
    /** Raw stores.settings.setup_checklist; read with parseChecklistState(). */
    setup_checklist?: unknown
}

type HomeData = {
    store: HomeStore
    week?: { total: number; orders: number; views: number }
    to_deliver?: number
    paid_count?: number
    reach?: ReachHome | null
    /** Set when this month's orders are near or past the plan's monthly orders (a nudge, never a block). */
    order_nudge?: OrderNudge | null
}

function CopyLink({ url, onCopied }: { url: string; onCopied: () => void }) {
    const [copied, setCopied] = useState(false)
    const copy = () => {
        navigator.clipboard?.writeText(url).then(() => {
            setCopied(true)
            onCopied()
            setTimeout(() => setCopied(false), 2000)
        })
    }
    return (
        <Button size="sm" variant="secondary" onClick={copy}>
            <Icon name={copied ? 'check' : 'content_copy'} size={15} />
            {copied ? 'Copied' : 'Copy link'}
        </Button>
    )
}

export default function SettingsHomeClient({ slug, orgSlug, initialData = null, firstName = null }: {
    slug: string
    orgSlug: string
    initialData?: HomeData | null
    firstName?: string | null
}) {
    const [data, setData] = useState<HomeData | null>(initialData)
    const [error, setError] = useState(false)
    const [linkCopied, setLinkCopied] = useState(false)
    const [bannerSeen, setBannerSeen] = useState(false)

    const load = useCallback(() => {
        setError(false)
        fetch(`/api/store/${slug}/overview?org=${encodeURIComponent(orgSlug)}`, { credentials: 'include' })
            .then((r) => (r.ok ? r.json() : Promise.reject()))
            .then(setData)
            .catch(() => setError(true))
    }, [slug, orgSlug])

    useEffect(() => {
        // The server render supplied the data; skip the redundant client round-trip.
        if (!initialData) load()
    }, [initialData, load])

    const store = data?.store
    if (error && !store) {
        return (
            <Panel flush>
                <LoadError title="Couldn't load your home page" onRetry={load} />
            </Panel>
        )
    }
    if (!store) {
        return (
            <div className="space-y-6">
                <Skeleton className="h-9 w-72" />
                <Skeleton className="h-4 w-48" />
                <Skeleton className="h-16 w-full max-w-2xl" />
                <Skeleton className="h-40 w-full" />
            </div>
        )
    }

    const settings = (tab: string) => `/org/${orgSlug}/${slug}/settings/${tab}`
    const out = reachLinks(orgSlug)
    const links: HomeLinks = {
        orders: settings('orders'), toFulfil: `${settings('orders')}?filter=to-fulfil`, analytics: settings('analytics'), reach: settings('reach'),
        billing: out.billing, reachApp: out.reachApp,
    }
    const reach = data?.reach ?? null
    const ownPaid = data?.paid_count ?? 0
    const sold = hasSold(ownPaid, reach?.everSold ?? 0)
    const siteUrl = storefrontUrl(store.slug, store.custom_domain)

    const checklist = parseChecklistState(store.setup_checklist)
    const linkShared = linkCopied || !!checklist.link_shared
    const steps = checklistSteps({
        productCount: store.product_count,
        paymentsEnabled: !!store.payments_enabled,
        deliveryZoneCount: store.delivery_zone_count ?? 0,
        hasLogo: !!store.logo_url,
        orderCount: store.order_count,
        linkShared,
    })
    const onLinkCopied = () => {
        if (linkShared) return
        setLinkCopied(true)
        // Best effort: if it fails the step simply ticks again on the next copy.
        updateSetupChecklist(store.id, { link_shared: true }).catch(() => {})
    }
    const copyLink = () => {
        navigator.clipboard?.writeText(siteUrl).then(onLinkCopied)
    }

    const banner = firstOrderBanner({
        ownPaid,
        reachEver: reach?.everSold ?? 0,
        weekOrders: (data?.week?.orders ?? 0) + (reach?.weekOrders ?? 0),
        seen: bannerSeen || !!checklist.first_order_seen,
    })
    const openBanner = () => {
        setBannerSeen(true)
        updateSetupChecklist(store.id, { first_order_seen: true }).catch(() => {})
        if (banner?.reach) openExternal(out.reachApp)
    }

    const todo = todoRows({
        toDeliver: data?.to_deliver ?? 0,
        reachToDeliver: reach?.toDeliver ?? 0,
        nudge: data?.order_nudge ?? null,
        plan: store.plan ?? 'free',
        reach,
        links,
    })
    const grow = !checklist.hidden && (
        <SetupChecklist storeId={store.id} steps={steps} settingsHref={settings} onCopyLink={copyLink} />
    )

    return (
        <div className="mx-auto max-w-3xl space-y-8">
            <header className="space-y-3">
                <h1 className="text-[28px] font-extrabold leading-tight tracking-tight text-foreground">{greeting(firstName, sold)}</h1>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[15px] text-muted-foreground">
                    <span className="font-semibold text-foreground">{store.name}</span>
                    {reach?.areaName && <span>· {reach.areaName}</span>}
                    <Status tone={store.active ? 'success' : 'danger'}>{store.active ? 'Live' : 'Offline'}</Status>
                    <span className="truncate">{storefrontDisplayUrl(store.slug, store.custom_domain)}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                    <CopyLink url={siteUrl} onCopied={onLinkCopied} />
                    <a
                        href={siteUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        // The storefront is customer-facing: open it in the browser, not inside the app shell.
                        onClick={(e) => { e.preventDefault(); openExternal(siteUrl) }}
                        className={buttonClass('secondary', 'sm')}
                    >
                        <Icon name="open_in_new" size={15} />
                        Visit storefront
                    </a>
                </div>
            </header>

            <Sentence parts={weekSentence({
                currency: store.currency ?? 'KES',
                ownSales: data?.week?.total ?? 0,
                ownOrders: data?.week?.orders ?? 0,
                views: data?.week?.views ?? 0,
                reachKes: reach?.weekKes ?? 0,
                reachOrders: reach?.weekOrders ?? 0,
                everSold: sold,
                links,
            })} />

            {banner && (
                <div role="status" className="flex flex-wrap items-center gap-4 rounded-2xl bg-[rgb(var(--highlight))] px-5 py-4 text-[rgb(var(--highlight-foreground))]">
                    <div className="min-w-0 flex-1">
                        <p className="text-[17px] font-extrabold">{banner.title}</p>
                        <p className="text-[14px]">{banner.body}</p>
                    </div>
                    {banner.reach ? (
                        <Button variant="primary" onClick={openBanner}>Open the Reach app</Button>
                    ) : (
                        <Link href={links.orders} onClick={openBanner} className={buttonClass('primary')}>See your order</Link>
                    )}
                </div>
            )}

            {!sold && grow}

            <Section caption="To do">
                {todo.map((r) => (
                    <Row key={r.id} icon={r.icon} tone={r.tone} title={r.title} href={r.href} external={r.external} />
                ))}
            </Section>

            {sold && grow}
        </div>
    )
}
