// @mcloud/verticals — the store's vertical, keyed by stores.type. There is one,
// `shop`. It names a default page set: the pages seeded when a store is created,
// and the fallback section list the storefront renders when a store has no page row. This package is Liquid-free — it only
// NAMES section types (strings); the storefront registry maps names to templates.

export type VerticalId = 'shop'

/** Names a section type; mapped to a Liquid template by the storefront registry. */
export interface SeedSection {
  type: string
  /** Settings laid over the section's schema defaults (page templates use this). */
  settings?: Record<string, unknown>
}

export interface SeedPage {
  slug: string // '' = home
  title: string
  position: number
  sections: SeedSection[]
}

export interface Vertical {
  id: VerticalId
  label: string
  defaultPages: SeedPage[]
}

export const VERTICALS: Record<VerticalId, Vertical> = {
  shop: {
    id: 'shop',
    label: 'Shop',
    defaultPages: [
      {
        slug: '',
        title: 'Home',
        position: 0,
        sections: [{ type: 'hero' }, { type: 'collections' }, { type: 'featured' }, { type: 'services' }, { type: 'all-products' }],
      },
    ],
  },
}

export function isVerticalId(type: string): type is VerticalId {
  return type === 'shop'
}

/** Resolve a store type to its vertical: always the shop, whatever the type (an old `ngo` row too). Never throws. */
export function getVertical(type: string | null | undefined): Vertical {
  if (type && isVerticalId(type)) return VERTICALS[type]
  return VERTICALS.shop
}

export { placesFor, storeSectionsFor, STORE_TAB_IDS, ALL_TAB_IDS } from './nav'
export type { NavSection, NavTab, NavSubTab, TabId } from './nav'

export { defaultsFor } from './schema'
export type { SettingField, SettingValues, SectionItem, ItemField, SelectOption, ShowIf, PaidPlan } from './schema'

export { PAGE_TEMPLATES, type PageTemplate, type PageTemplateId } from './page-templates'
