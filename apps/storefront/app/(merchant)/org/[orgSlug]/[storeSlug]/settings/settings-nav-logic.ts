// Pure helpers for the store settings shell: the nav model as shell sections, and which tab a URL
// is on. No React, so they run under bare `node --test` (see settings-nav-logic.test.ts).
import { placesFor, STORE_TAB_IDS, type NavSection } from '@mcloud/verticals'
import { planAllowsRequired, type Plan } from '@mcloud/merchant/plans'
import type { ShellNavSection } from '@mcloud/ui/kit/nav-logic'

export function settingsPath(orgSlug: string, storeSlug: string, tab?: string) {
    const base = `/org/${orgSlug}/${storeSlug}/settings`
    return tab && tab !== 'home' ? `${base}/${tab}` : base
}

/**
 * The vertical's nav as shell sections. Sub-tabs are not repeated here (Integrations' page has its
 * own tabs); a tab that has them links straight to the first, since the parent route has no page
 * of its own. Beta tabs say so; a plan-gated tab names the plan that unlocks it, only to stores below it.
 */
const PLAN_NAME = { hobby: 'Hobby', pro: 'Pro' } as const

/** Where the nav's links out go: the store's public site and the org's billing (on the web). */
export type NavLinksOut = { storefront: string; billing: string }

export function settingsSections(
    groups: readonly NavSection[], orgSlug: string, storeSlug: string, plan: Plan, out: NavLinksOut,
): ShellNavSection[] {
    return groups.map((g) => ({
        id: g.id,
        label: g.label,
        items: g.tabs.map((t) => t.external
            ? { id: t.id, label: t.label, icon: t.icon, href: out[t.external], external: true }
            : {
                id: t.id,
                label: t.label,
                icon: t.icon,
                image: t.image,
                imageDark: t.imageDark,
                href: settingsPath(orgSlug, storeSlug, t.subTabs?.length ? `${t.id}/${t.subTabs[0].id}` : t.id),
                badge: t.beta ? 'Beta' : t.plan && !planAllowsRequired(plan, t.plan) ? PLAN_NAME[t.plan] : undefined,
            }),
    }))
}

// Pages that take over the whole window (no sidebar or tab bar) and manage their own scrolling.
export const FULL_SCREEN_TABS = new Set(['editor'])

const PLACES = new Set(placesFor().map((t) => t.id))

/** The place (sidebar item, phone tab) a page belongs to: itself, or Store for a page listed on the Store page. */
export function placeOf(tab: string): string | undefined {
    if (PLACES.has(tab)) return tab
    return STORE_TAB_IDS.has(tab) ? 'store' : undefined
}

/**
 * "‹ Store" above a page listed on the Store page, in place of breadcrumbs. Not on the Editor: it has its own
 * toolbar and full-height layout, and the sidebar or tab bar is its way back.
 */
export function backLinkFor(tab: string, orgSlug: string, storeSlug: string): { label: string; href: string } | null {
    if (!STORE_TAB_IDS.has(tab) || FULL_SCREEN_TABS.has(tab)) return null
    return { label: 'Store', href: settingsPath(orgSlug, storeSlug, 'store') }
}

/** The settings tab a path is on: "/org/a/s/settings/integrations/payments" -> "integrations". */
export function tabFromPath(pathname: string): string {
    return pathname.split('/settings/')[1]?.split(/[/?#]/)[0] || 'home'
}
