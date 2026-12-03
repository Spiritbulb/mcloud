// Nav model for the merchant admin, derived from the vertical. Pure data (no
// React) so it is unit-testable and so the web app is not the only consumer.
//
// Gate on vertical.commerce, never on id === 'ngo': a future vertical must
// inherit correct behaviour without editing this file.

import type { Vertical } from './index'

export type NavSubTab = { readonly id: string; readonly label: string }

export type NavTab = {
  readonly id: string
  readonly label: string
  readonly icon: string
  /** Square image (a path served by the storefront) shown instead of `icon`, for a partner's own mark. */
  readonly image?: string
  readonly beta?: boolean
  /**
   * The lowest plan that unlocks this tab; the nav badges it for stores below that plan. Only for
   * tabs whose page is gated as a whole (see PLAN_LIMITS in @mcloud/merchant/plans), not for tabs
   * with a gated part inside, which the page itself explains.
   */
  readonly plan?: 'hobby' | 'pro'
  readonly subTabs?: readonly NavSubTab[]
}

export type NavSection = {
  readonly id: string
  readonly label: string
  readonly tabs: readonly NavTab[]
}

/** Groups every vertical shows, in order, around the vertical-specific middle. */
const SITE: NavSection = {
  id: 'site',
  label: 'Site',
  tabs: [
    { id: 'home', label: 'Overview', icon: 'home' },
    { id: 'general', label: 'General', icon: 'storefront' },
    { id: 'brand', label: 'Brand', icon: 'palette' },
    // One Editor: theme and content are the same job ("make my site look right").
    // Future customisation surfaces land here as rail entries, not as new nav tabs.
    { id: 'editor', label: 'Editor', icon: 'edit_note' },
  ],
}

const ADVANCED: NavSection = {
  id: 'advanced',
  label: 'Advanced',
  tabs: [
    { id: 'members', label: 'Members', icon: 'group', plan: 'hobby' },
    { id: 'domain', label: 'Domain', icon: 'language', plan: 'hobby' },
    {
      id: 'integrations',
      label: 'Integrations',
      icon: 'link',
      subTabs: [
        { id: 'payments', label: 'Payments' },
        { id: 'notifications', label: 'Notifications' },
        { id: 'social', label: 'Socials' },
      ],
    },
  ],
}


/** Commerce verticals: sell things, so they get a catalog and a commerce group. */
const CATALOG: NavSection = {
  id: 'catalog',
  label: 'Catalog',
  tabs: [
    { id: 'products', label: 'Products', icon: 'inventory_2' },
    { id: 'services', label: 'Services', icon: 'home_repair_service' },
  ],
}

const COMMERCE: NavSection = {
  id: 'commerce',
  label: 'Commerce',
  tabs: [
    { id: 'orders', label: 'Orders', icon: 'receipt_long' },
    { id: 'reviews', label: 'Reviews', icon: 'reviews' },
    { id: 'analytics', label: 'Analytics', icon: 'bar_chart' },
    { id: 'reach', label: 'Reach marketplace', icon: 'hub', image: '/brand/reach.png' },
    { id: 'customers', label: 'Customers', icon: 'person', plan: 'hobby' },
    { id: 'blog', label: 'Blog', icon: 'article', plan: 'hobby' },
  ],
}

const LOGISTICS: NavSection = {
  id: 'logistics',
  label: 'Logistics',
  tabs: [
    { id: 'logistics', label: 'Delivery Options', icon: 'box', beta: true },
    { id: 'tracking', label: 'Track orders', icon: 'map', beta: true },
  ]
}

/**
 * Non-commerce verticals: no catalog, no customer accounts. Donations ARE
 * orders (tagged metadata.isDonation), so the orders tab stays, relabelled.
 *
 * There is no separate Content group: content authoring is a rail entry inside
 * the Editor, because "write my mission" and "pick my colours" are one job to a
 * merchant, and splitting them across two tabs made them two.
 */
const DONATIONS: NavSection = {
  id: 'donations',
  label: 'Donations',
  tabs: [
    { id: 'orders', label: 'Donations', icon: 'volunteer_activism' },
    { id: 'analytics', label: 'Analytics', icon: 'bar_chart' },
    { id: 'blog', label: 'Blog', icon: 'article', plan: 'hobby' },
  ],
}

/** The admin nav for a vertical. */
export function sectionsFor(vertical: Vertical): NavSection[] {
  return vertical.commerce
    ? [SITE, CATALOG, COMMERCE, LOGISTICS, ADVANCED]
    : [SITE, DONATIONS, ADVANCED]
}

/**
 * Every tab id any vertical can show. Keeps routing/active-tab exhaustive.
 *
 * `content` is no longer in any nav group, but its route still exists and is still
 * reachable by URL. It stays listed until that page is retired, so nothing that
 * resolves a tab id from a path falls off the type. `appearance` was retired into
 * `brand` (logo, icon) and the Editor (colours, fonts, slides); its URL redirects.
 */
export const ALL_TAB_IDS = [
  'home', 'general', 'brand', 'editor',
  'products', 'services',
  'orders', 'reviews', 'analytics', 'customers', 'blog',
  'content',
  'members', 'domain', 'integrations',
  'billing',
  'logistics', 'tracking',
  'reach',
] as const

export type TabId = (typeof ALL_TAB_IDS)[number]