// Nav model for the merchant admin. Pure data (no React) so it is unit-testable
// and so the web app is not the only consumer.

export type NavSubTab = { readonly id: string; readonly label: string }

export type NavTab = {
  readonly id: string
  readonly label: string
  readonly icon: string
  /** Square image (a path served by the storefront) shown instead of `icon`, for a partner's own mark. */
  readonly image?: string
  /** The same mark for the dark theme, when `image` would not show on a dark sidebar. */
  readonly imageDark?: string
  readonly beta?: boolean
  /**
   * The lowest plan that unlocks this tab; the nav badges it for stores below that plan. Only for
   * tabs whose page is gated as a whole (see PLAN_LIMITS in @mcloud/merchant/plans), not for tabs
   * with a gated part inside, which the page itself explains.
   */
  readonly plan?: 'hobby' | 'pro'
  readonly subTabs?: readonly NavSubTab[]
  /** A link out instead of a settings page: the store's public site, or the org's billing on the web. */
  readonly external?: 'storefront' | 'billing'
}

export type NavSection = {
  readonly id: string
  /** A heading for the group (the Store page shows every group with one). */
  readonly label?: string
  readonly tabs: readonly NavTab[]
}

// The Reach seller app's shape, so things are in the same place on phone and web
// (docs/superpowers/specs/2026-12-08-reach-shell-design.md). A few places in the sidebar (the bottom tab bar on a
// phone), and a Store page listing the rest in the app's sections. Route ids never change with a label: `brand` is
// labelled Look and keeps its URL.
const PLACES: readonly NavTab[] = [
  { id: 'home', label: 'Home', icon: 'home' },
  { id: 'orders', label: 'Orders', icon: 'receipt_long' },
  { id: 'products', label: 'Products', icon: 'inventory_2' },
  { id: 'store', label: 'Store', icon: 'storefront' },
  { id: 'account', label: 'Account', icon: 'account_circle' },
]

const STORE_PAGE: readonly NavSection[] = [
  { id: 'reach', label: 'Selling on Reach', tabs: [{ id: 'reach', label: 'Reach', icon: 'hub', image: '/brand/reach-mark-light.svg', imageDark: '/brand/reach-mark-dark.svg' }] },
  {
    id: 'storefront',
    label: 'Your storefront',
    tabs: [
      { id: 'brand', label: 'Look', icon: 'palette' },
      // One Editor: theme and content are the same job ("make my site look right").
      { id: 'editor', label: 'Editor', icon: 'edit_note' },
      { id: 'blog', label: 'Blog', icon: 'article', plan: 'hobby' },
      { id: 'domain', label: 'Domain', icon: 'language', plan: 'hobby' },
      { id: 'visit', label: 'Visit storefront', icon: 'public', external: 'storefront' },
    ],
  },
  {
    id: 'selling',
    label: 'Selling',
    tabs: [
      { id: 'services', label: 'Services', icon: 'home_repair_service' },
      { id: 'customers', label: 'Customers', icon: 'person', plan: 'hobby' },
      { id: 'reviews', label: 'Reviews', icon: 'reviews' },
      { id: 'signups', label: 'Sign-ups', icon: 'contact_mail' },
      { id: 'logistics', label: 'Delivery options', icon: 'box', beta: true },
      { id: 'tracking', label: 'Track orders', icon: 'map', beta: true },
    ],
  },
  {
    id: 'team',
    label: 'Team and numbers',
    tabs: [
      { id: 'analytics', label: 'Analytics', icon: 'bar_chart' },
      { id: 'members', label: 'Members', icon: 'group', plan: 'hobby' },
    ],
  },
  {
    id: 'settings',
    label: 'Settings',
    tabs: [
      { id: 'general', label: 'General', icon: 'tune' },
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
  },
  { id: 'plan', label: 'Plan and billing', tabs: [{ id: 'billing', label: 'Billing', icon: 'credit_card', external: 'billing' }] },
]

/** The sidebar's places (the bottom tab bar on a phone). */
export function placesFor(): NavTab[] {
  return [...PLACES]
}

/** The Store page's sections. */
export function storeSectionsFor(): NavSection[] {
  return [...STORE_PAGE]
}

/** Pages listed on the Store page (not links out): they show "‹ Store" and mark Store active. */
export const STORE_TAB_IDS: ReadonlySet<string> = new Set(STORE_PAGE.flatMap((s) => s.tabs).filter((t) => !t.external).map((t) => t.id))

/**
 * Every tab id the nav can show. Keeps routing/active-tab exhaustive.
 *
 * `appearance` was retired into `brand` (logo, icon) and the Editor (colours, fonts,
 * slides); its URL redirects.
 */
export const ALL_TAB_IDS = [
  'home', 'general', 'brand', 'editor',
  'products', 'services',
  'orders', 'reviews', 'signups', 'analytics', 'customers', 'blog',
  'members', 'domain', 'integrations',
  'billing',
  'logistics', 'tracking',
  'reach',
  'visit',
  'store', 'account',
] as const

export type TabId = (typeof ALL_TAB_IDS)[number]