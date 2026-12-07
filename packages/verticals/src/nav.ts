// Nav model for the merchant admin. Pure data (no React) so it is unit-testable
// and so the web app is not the only consumer.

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

/** The admin nav. */
export function sectionsFor(): NavSection[] {
  return [SITE, CATALOG, COMMERCE, LOGISTICS, ADVANCED]
}

/**
 * Every tab id the nav can show. Keeps routing/active-tab exhaustive.
 *
 * `appearance` was retired into `brand` (logo, icon) and the Editor (colours, fonts,
 * slides); its URL redirects.
 */
export const ALL_TAB_IDS = [
  'home', 'general', 'brand', 'editor',
  'products', 'services',
  'orders', 'reviews', 'analytics', 'customers', 'blog',
  'members', 'domain', 'integrations',
  'billing',
  'logistics', 'tracking',
  'reach',
] as const

export type TabId = (typeof ALL_TAB_IDS)[number]