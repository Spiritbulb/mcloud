// lib/sections.ts
// Storefront-side registry: maps a page section `type` to the Liquid section
// file that renders it (in whichever theme folder the store uses) and the slice of render context it needs.
// @mcloud/liquid stays a dumb renderer; this file holds the storefront's
// knowledge of what data each section consumes. Adding a section type = a new
// entry here + a .liquid file in packages/liquid.

import type { ColorSystem } from './color-logic'
import { HERO_DEFAULT_SCHEME } from './color-legacy-logic'
import { VERTICALS } from '@mcloud/verticals'
import type { PaidPlan, SettingField } from '@mcloud/verticals'
import type { Plan } from '@mcloud/merchant/plans'
import { heroSlides } from './hero'
import { MAX_PICKED_PRODUCTS, selectProducts } from './product-selection'

export type SectionType =
  | 'hero'
  | 'collections'
  | 'featured'
  | 'all-products'
  | 'gallery'
  | 'services'

export interface PageSection {
  type: string
  settings?: Record<string, unknown>
}

export interface PageRenderContext {
  store: unknown
  products: unknown[]
  collections: unknown[]
  featuredProducts: unknown[]
  services?: unknown[]
  /** The store's colours. Absent: the default look (a store with no saved colours). */
  colors?: ColorSystem
  /** The Editor preview: a section with nothing to show renders a note instead of nothing. Never for visitors. */
  placeholders?: boolean
  /**
   * The store's plan (getStorePlan). Paid sections and layouts above it are drawn in their free
   * form for visitors, and in full with a note in the Editor. Missing: Free.
   */
  plan?: Plan
}

export interface SectionDef {
  /**
   * The section's Liquid file, without theme or extension ('hero', 'collections-grid').
   * renderPage picks the folder from the store's theme (lib/store-themes.ts).
   */
  file: string
  /** `settings` is this section's own config, for sections whose content depends on it (picked products). */
  pickContext: (ctx: PageRenderContext, settings?: Record<string, unknown>) => Record<string, unknown>
  /** Human name, shown in the Editor's section list. */
  label: string
  /** One line for the Editor's "Add section" picker. */
  description?: string
  /**
   * What a merchant may configure on this section. The admin GENERATES its form
   * from this: adding a field here grows the UI with no admin code.
   *
   * A `default` MUST equal the string the template currently hardcodes, or every
   * existing store's copy changes the moment this ships.
   */
  schema?: readonly SettingField[]
  /** The plan this section needs, if above Free (lib/section-plans.ts). */
  plan?: PaidPlan
}

/** Heading + eyebrow, the two things every section shows. */
const copy = (heading: string, eyebrow: string): readonly SettingField[] => [
  { id: 'heading', type: 'text', label: 'Heading', default: heading },
  { id: 'eyebrow', type: 'text', label: 'Label above heading', default: eyebrow },
]

/**
 * Settings every section has, declared once. The Editor shows them on every
 * section panel; renderPage honours `hidden` before it looks at the type.
 */
export const COMMON_SECTION_SCHEMA: readonly SettingField[] = [
  { id: 'color_scheme', type: 'scheme', label: 'Colour scheme' },
  { id: 'hidden', type: 'toggle', label: 'Hide this section', default: false },
]

/**
 * The scheme a section wears when the merchant has not picked one. A full-layout hero keeps
 * the band it always had (the old primary colour, now the Dark scheme). Split and minimal
 * heroes always put their copy on the page background, so they sit on the page, like every
 * other section. The templates treat any other layout value as full.
 */
export function defaultSchemeFor(type: string, system: ColorSystem, settings?: Record<string, unknown>): string {
  if (type !== 'hero') return system.page
  const layout = settings?.layout
  return layout === 'split' || layout === 'minimal' ? system.page : HERO_DEFAULT_SCHEME
}

/** How many cards across. `auto` is the fluid grid the templates always had. */
const columns: SettingField = {
  id: 'columns', type: 'select', label: 'Columns', default: 'auto',
  options: [
    { value: 'auto', label: 'Automatic' },
    { value: '2', label: '2' },
    { value: '3', label: '3' },
    { value: '4', label: '4' },
  ],
}

const cardStyle: SettingField = {
  id: 'card_style', type: 'select', label: 'Card style', default: 'flat',
  options: [
    { value: 'flat', label: 'Flat' },
    { value: 'bordered', label: 'Bordered' },
    { value: 'shadow', label: 'Shadow' },
  ],
}

export const SECTION_REGISTRY: Record<SectionType, SectionDef> = {
  hero: {
    file: 'hero',
    label: 'Hero',
    description: 'Large banner with slides, headline and a call to action.',
    // The hero is ONE shape: a list of slides (a single-image hero is a list of
    // one). heroSlides() normalises whatever a store actually has — including the
    // legacy flat keys — so the template has no branch to get wrong.
    pickContext: (ctx) => {
      const store = ctx.store as {
        settings?: Record<string, unknown> | null
        name?: string
        description?: string | null
      }
      return {
        store: ctx.store,
        slides: heroSlides({
          settings: store?.settings,
          storeName: store?.name ?? '',
          storeDescription: store?.description,
        }),
      }
    },
    // The hero's copy lives in the slides, not in section config, so it declares no
    // heading/eyebrow. Its slides are edited in the Editor's hero panel.
    schema: [
      {
        id: 'layout', type: 'select', label: 'Layout', default: 'full',
        options: [
          { value: 'full', label: 'Full-bleed image' },
          { value: 'split', label: 'Image beside text' },
          { value: 'minimal', label: 'Text only' },
        ],
      },
      {
        id: 'overlay', type: 'select', label: 'Darken photo', default: 'light',
        options: [
          { value: 'none', label: 'None' },
          { value: 'light', label: 'Light' },
          { value: 'medium', label: 'Medium' },
          { value: 'strong', label: 'Strong' },
        ],
      },
      {
        id: 'height', type: 'select', label: 'Height', default: 'standard',
        options: [
          { value: 'short', label: 'Short' },
          { value: 'standard', label: 'Standard' },
          { value: 'tall', label: 'Full screen' },
        ],
      },
    ],
  },
  collections: {
    file: 'collections-grid',
    label: 'Collections',
    description: 'A grid of your product collections.',
    pickContext: (ctx) => ({ store: ctx.store, collections: ctx.collections }),
    schema: [
      ...copy('Shop by Category', 'Collections'),
      { id: 'subheading', type: 'text', label: 'Subheading', default: 'Curated selections for every need' },
      columns,
    ],
  },
  featured: {
    file: 'featured-products',
    label: 'Featured products',
    description: 'Products you choose, or your featured ones if you have not chosen any.',
    // Picked products win; with none picked this is what it always was (the featured
    // collection, else the newest). ctx.products is every active product, so a pick
    // that was hidden or deleted simply drops out.
    pickContext: (ctx, settings) => ({
      store: ctx.store,
      products: selectProducts(
        settings?.productIds,
        ctx.products as { id: string }[],
        ctx.featuredProducts as { id: string }[],
      ),
    }),
    schema: [
      ...copy('Top Picks', 'Featured Collection'),
      { id: 'productIds', type: 'products', label: 'Products to show', max: MAX_PICKED_PRODUCTS },
      columns,
      cardStyle,
    ],
  },
  'all-products': {
    file: 'all-products',
    label: 'All products',
    description: 'Every product in your catalog.',
    pickContext: (ctx) => ({ store: ctx.store, products: ctx.products }),
    schema: [...copy('Browse Everything', 'All Products'), columns, cardStyle],
  },
  gallery: {
    file: 'gallery',
    label: 'Gallery',
    description: 'A grid of photos with captions.',
    pickContext: (ctx) => ({ store: ctx.store }),
    schema: [
      ...copy('Recent Shoots', 'Gallery'),
      { id: 'limit', type: 'number', label: 'Photos to show', default: 8, min: 1, max: 30 },
      { id: 'ctaText', type: 'text', label: 'Link button text', default: 'View full gallery' },
      { id: 'ctaUrl', type: 'text', label: 'Link button URL', default: '' },
    ],
  },
    services: {
    file: 'services',
    label: 'Services',
    description: 'Services customers can book.',
    pickContext: (ctx) => ({ store: ctx.store, services: ctx.services }),
    schema: [
     ...copy('What We Offer', 'Services'),
      { id: 'limit', type: 'number', label: 'Services to show', default: 3, min: 1, max: 12 },
   ],
  },
}

/**
 * The Home page's default section list. Used as the fallback when a store has no
 * seeded `pages` row.
 */
export function defaultHomeSections(): PageSection[] {
  const home = VERTICALS.shop.defaultPages.find((p) => p.slug === '')
  return (home?.sections ?? []).map((s) => ({ type: s.type }))
}

/** Back-compat: the Home section list (existing callers/tests). */
export const DEFAULT_HOME_SECTIONS: PageSection[] = defaultHomeSections()
