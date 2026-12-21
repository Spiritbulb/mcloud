'use client'

import { useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import { AppShell, ContextSwitcher, ShellAccountLink, ShellLink } from '@mcloud/ui/kit/app-shell'
import { EmptyState } from '@mcloud/ui/kit/empty-state'
import { placesFor } from '@mcloud/verticals'
import type { TabId } from '@mcloud/verticals'
import { storefrontDisplayUrl, storefrontUrl } from '@mcloud/merchant/storefront-url'
import { useOrgContext } from '@mcloud/merchant/org-context'
import { reachLinks } from '@/lib/reach-links'
import { ReachLogo } from '@/components/reach-logo'
import { countToDeliver } from '@/lib/admin/order-actions'
import { ORDERS_CHANGED } from '@/components/store/use-order-changes'
import { FULL_SCREEN_TABS, backLinkFor, placeOf, settingsPath, settingsSections, tabFromPath } from './settings-nav-logic'

// The nav model lives in @mcloud/verticals (it is data about the vertical, not about React).
// Re-exported here so existing consumers keep their import.
export type { TabId }

export default function SettingsShell({
    children,
    orgSlug,
    slug,
    initialStore,
    initialError,
}: {
    children: React.ReactNode
    orgSlug: string
    slug: string
    initialStore: any
    initialError: 'unauthenticated' | 'forbidden' | 'unknown' | null
}) {
    const store = initialStore
    const error = initialError
    const { stores: pickerStores, orgSlug: ctxOrgSlug } = useOrgContext()
    const pathname = usePathname()
    const links = reachLinks(orgSlug, slug)
    const toDeliver = useToDeliver(store?.id, pathname)

    if (error || !store) {
        return (
            <div className="flex h-[100dvh] items-center justify-center bg-background px-6">
                <EmptyState
                    icon={error === 'unauthenticated' ? 'lock' : 'error'}
                    title={
                        error === 'unauthenticated' ? 'You need to be signed in.'
                            : error === 'forbidden' ? "You don't have access to this store."
                                : error === 'unknown' ? 'Something went wrong loading your store.'
                                    : 'Store not found.'
                    }
                    description={
                        error === 'unauthenticated'
                            ? <a href={links.signIn} className="underline underline-offset-4">Sign in</a>
                            : <a href={links.signOut} className="underline underline-offset-4">Sign out and try again</a>
                    }
                />
            </div>
        )
    }

    // store.plan is resolved from the subscription rows there (resolvePlan), not the legacy is_pro column.
    const isPaid = !!store.is_pro
    // The Reach app's shape (docs/superpowers/specs/2026-12-08-reach-shell-design.md): five places in the sidebar
    // and the phone's tab bar; everything else is on the Store page, whose pages lead back to it.
    const [places] = settingsSections([{ id: 'places', tabs: placesFor() }], orgSlug, slug, store.plan ?? 'free', {
        storefront: storefrontUrl(store.slug, store.custom_domain),
        billing: links.billing,
    })
    const items = places.items.map((i) => (i.id === 'orders' ? { ...i, count: toDeliver, countLabel: 'to deliver' } : i))
    const tab = tabFromPath(pathname)
    // The Editor takes the whole window and draws its own way back. It is still a child of
    // settings/layout.tsx, so it renders only for someone who can access the store.
    if (FULL_SCREEN_TABS.has(tab)) return <div className="h-[100dvh] overflow-hidden bg-background">{children}</div>
    const activeId = placeOf(tab)
    const account = items.find((i) => i.id === 'account')!

    const user = {
        name: store.user?.name ?? 'Account',
        email: store.user?.email ?? '',
        avatarUrl: store.user?.avatar_url ?? undefined,
    }

    const context = (
        <ContextSwitcher
            name={store.name}
            detail={storefrontDisplayUrl(store.slug, store.custom_domain)}
            logo={store.icon_url ?? store.logo_url}
            menuLabel="Switch store"
            options={pickerStores.map((s) => ({
                key: s.slug,
                name: s.name,
                logo: s.icon_url ?? s.logo_url,
                href: settingsPath(ctxOrgSlug ?? orgSlug, s.slug),
            }))}
            links={[
                { label: 'View site', href: storefrontUrl(store.slug, store.custom_domain), icon: 'open_in_new', external: true },
                { label: 'All stores', href: links.allStores, icon: 'storefront' },
            ]}
        />
    )

    return (
        <AppShell
            sections={[{ id: 'places', items: items.filter((i) => i.id !== 'account') }]}
            tabs={items}
            activeId={activeId}
            brandHref={links.org}
            logo={<ReachLogo />}
            context={context}
            back={backLinkFor(tab, orgSlug, slug)}
            footer={(rail) => (
                <>
                    {!isPaid && (
                        <ShellLink rail={rail} large item={{ id: 'upgrade', label: 'Upgrade', icon: 'workspace_premium', href: links.billing }} />
                    )}
                    <ShellAccountLink user={user} href={account.href} active={activeId === 'account'} rail={rail} large />
                </>
            )}
            content="page"
            size="large"
        >
            {children}
        </AppShell>
    )
}

/** A badge count this fresh is reused on navigation instead of asking the server again. */
const TO_DELIVER_FRESH_MS = 60_000

/**
 * Orders waiting to be delivered, for the Orders badge: fetched after the page shows (never holding it up), on
 * navigation when the last count is over a minute old, and at once when Orders saves a change.
 */
function useToDeliver(storeId: string | undefined, pathname: string): number {
    const [count, setCount] = useState(0)
    const loadedAt = useRef<{ storeId: string; at: number } | null>(null)
    useEffect(() => {
        if (!storeId) return
        let live = true
        const load = () => {
            loadedAt.current = { storeId, at: Date.now() }
            countToDeliver(storeId).then((n) => { if (live) setCount(n) }, () => {})
        }
        const last = loadedAt.current
        if (!last || last.storeId !== storeId || Date.now() - last.at > TO_DELIVER_FRESH_MS) load()
        window.addEventListener(ORDERS_CHANGED, load)
        return () => { live = false; window.removeEventListener(ORDERS_CHANGED, load) }
    }, [storeId, pathname])
    return count
}
