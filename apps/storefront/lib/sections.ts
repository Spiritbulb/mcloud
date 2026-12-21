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
import { cleanItems, contactHref, heroExtras, mapUrls, promoEnds, shopLooks } from './section-context'
import { videoEmbed } from './video-embed'
import { MAX_TESTIMONIALS, type Testimonial } from './testimonial-reviews'

export type SectionType =
  | 'hero'
  | 'collections'
  | 'featured'
  | 'all-products'
  | 'gallery'
  | 'services'
  | 'story'
  | 'columns'
  | 'faq'
  | 'testimonials'
  | 'contact'
  | 'location'
  | 'logos'
  | 'video'
  | 'promo'
  | 'shop-look'
  | 'signup'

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
  /**
   * The prefix in-store links start with (storeLinkBase): '' on the store's own domain, '/store/<slug>'
   * on the platform host. Templates read it as `store.base_path`. Missing: the platform form.
   */
  linkBase?: string
  /** The Editor preview: a section with nothing to show renders a note instead of nothing. Never for visitors. */
  placeholders?: boolean
  /**
   * The store's plan (getStorePlan). Paid sections and layouts above it are drawn in their free
   * form for visitors, and in full with a note in the Editor. Missing: Free.
   */
  plan?: Plan
  /** The store's newest published reviews, for a Testimonials section (testimonialsFor). */
  reviews?: Testimonial[]
}

/** The Editor's stand-ins for a store with no published reviews yet (never shown to visitors). */
const SAMPLE_TESTIMONIALS: Testimonial[] = [
  { text: 'Ordered on Monday, delivered on Tuesday. Exactly like the photos.', title: 'Wanjiku M.', place: 'Nairobi', stars: 5, image: '' },
  { text: 'Friendly and quick on WhatsApp. I will order again.', title: 'Otieno K.', place: 'Kisumu', stars: 5, image: '' },
  { text: 'Good quality and fairly priced.', title: 'Amina H.', place: 'Mombasa', stars: 4, image: '' },
]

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
  /** Written once in classic for every theme (it uses only shared tokens), so falling back is expected. */
  shared?: boolean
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
  // Photo-behind-text layouts keep the hero band; the rest put their copy on the page.
  const layout = settings?.layout
  return layout === undefined || layout === 'full' || layout === 'slideshow' || layout === 'video'
    || typeof layout !== 'string' || !KNOWN_HERO_LAYOUTS.has(layout)
    ? HERO_DEFAULT_SCHEME
    : system.page
}

const KNOWN_HERO_LAYOUTS = new Set(['full', 'split', 'minimal', 'spotlight', 'slideshow', 'editorial', 'collage', 'strip', 'video'])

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

/** Most lists hold up to 12 things (spec 2026-12-08). */
export const MAX_ITEMS = 12

const layoutField = (options: { value: string; label: string }[]): SettingField => ({
  id: 'layout', type: 'select', label: 'Layout', default: options[0].value, options,
})

/** A section whose template reads only its own settings and its cleaned `items`. */
const withItems = (max = MAX_ITEMS) => (ctx: PageRenderContext, settings?: Record<string, unknown>) => ({
  store: ctx.store,
  items: cleanItems(settings?.items, max),
})

const button: readonly SettingField[] = [
  { id: 'buttonText', type: 'text', label: 'Button text', default: '' },
  { id: 'buttonUrl', type: 'text', label: 'Button link', default: '', placeholder: 'https:// or wa.me/2547…' },
]

export const SECTION_REGISTRY: Record<SectionType, SectionDef> = {
  hero: {
    file: 'hero',
    label: 'Hero',
    description: 'Large banner with slides, headline and a call to action.',
    // The hero is ONE shape: a list of slides (a single-image hero is a list of
    // one). heroSlides() normalises whatever a store actually has — including the
    // legacy flat keys — so the template has no branch to get wrong.
    pickContext: (ctx, settings) => {
      const store = ctx.store as {
        settings?: Record<string, unknown> | null
        name?: string
        description?: string | null
      }
      const slides = heroSlides({
        settings: store?.settings,
        storeName: store?.name ?? '',
        storeDescription: store?.description,
      })
      return {
        store: ctx.store,
        slides,
        // The layouts every theme shares (spotlight, editorial, collage, strip, video).
        ...heroExtras({
          settings, products: ctx.products, store: store as never, slides,
          plan: ctx.plan ?? 'free', preview: !!ctx.placeholders,
        }),
      }
    },
    // The hero's copy lives in the slides, not in section config, so it declares no
    // heading/eyebrow. Its slides are edited in the Editor's hero panel.
    schema: [
      {
        id: 'layout', type: 'select', label: 'Layout', default: 'full',
        // Paid layouts fall back for visitors below their plan (lib/section-plans.ts).
        options: [
          { value: 'full', label: 'Full-bleed image' },
          { value: 'split', label: 'Image beside text' },
          { value: 'minimal', label: 'Text only' },
          { value: 'spotlight', label: 'Product spotlight' },
          { value: 'slideshow', label: 'Slideshow' },
          { value: 'editorial', label: 'Editorial big type', plan: 'hobby', fallback: 'minimal' },
          { value: 'collage', label: 'Collage', plan: 'hobby', fallback: 'full' },
          { value: 'strip', label: 'Text with scrolling strip', plan: 'hobby', fallback: 'minimal' },
          { value: 'video', label: 'Video background', plan: 'pro', fallback: 'full' },
        ],
      },
      { id: 'spotlight', type: 'products', label: 'Product', max: 1, showIf: { field: 'layout', in: ['spotlight'] } },
      {
        id: 'strip', type: 'items', label: 'Strip messages', noun: 'message', max: 8,
        showIf: { field: 'layout', in: ['strip'] },
        fields: [{ key: 'title', label: 'Message', kind: 'text', placeholder: 'Free delivery in Nairobi' }],
      },
      { id: 'video', type: 'video', label: 'Video clip', showIf: { field: 'layout', in: ['video'] } },
      { id: 'poster', type: 'image', label: 'Poster image (shown before the clip plays and on phones)', showIf: { field: 'layout', in: ['video'] } },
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
  story: {
    file: 'story',
    shared: true,
    label: 'Our story',
    description: 'A photo beside a few words about you, with an optional button.',
    pickContext: (ctx) => ({ store: ctx.store }),
    schema: [
      layoutField([
        { value: 'beside', label: 'Image beside text' },
        { value: 'card', label: 'Text card over image' },
        { value: 'text', label: 'Text only' },
      ]),
      {
        id: 'image_side', type: 'select', label: 'Photo side', default: 'left', showIf: { field: 'layout', in: ['beside'] },
        options: [{ value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }],
      },
      { id: 'eyebrow', type: 'text', label: 'Label above heading', default: 'About us' },
      { id: 'heading', type: 'text', label: 'Heading', default: 'Our story' },
      {
        id: 'text', type: 'textarea', label: 'Text',
        default: 'Tell customers who you are, how you started and what you care about. A few honest lines build trust.',
      },
      { id: 'image', type: 'image', label: 'Photo' },
      ...button,
    ],
  },
  columns: {
    file: 'columns',
    shared: true,
    label: 'Columns',
    description: 'Two to four short points side by side: why buy from you, or how ordering works.',
    pickContext: withItems(),
    schema: [
      layoutField([
        { value: 'icons', label: 'Icons' },
        { value: 'cards', label: 'Image cards' },
        { value: 'steps', label: 'Numbered steps' },
      ]),
      {
        id: 'per_row', type: 'select', label: 'Per row', default: '3',
        options: [{ value: '2', label: '2' }, { value: '3', label: '3' }, { value: '4', label: '4' }],
      },
      { id: 'eyebrow', type: 'text', label: 'Label above heading', default: '' },
      { id: 'heading', type: 'text', label: 'Heading', default: 'Why shop with us' },
      {
        id: 'items', type: 'items', label: 'Columns', noun: 'column', max: MAX_ITEMS,
        fields: [
          { key: 'icon', label: 'Icon', kind: 'icon' },
          { key: 'image', label: 'Photo (image cards)', kind: 'image' },
          { key: 'title', label: 'Title', kind: 'text' },
          { key: 'text', label: 'Text', kind: 'textarea' },
          { key: 'buttonText', label: 'Button text', kind: 'text' },
          { key: 'buttonUrl', label: 'Button link', kind: 'url' },
        ],
        default: [
          { icon: 'delivery', title: 'Delivery countrywide', text: 'Same day in town, two to three days everywhere else.' },
          { icon: 'payment', title: 'Pay on delivery', text: 'M-Pesa or cash when your order arrives.' },
          { icon: 'support', title: 'Talk to a person', text: 'Questions? Message us on WhatsApp and we reply fast.' },
        ],
      },
    ],
  },
  faq: {
    file: 'faq',
    shared: true,
    label: 'FAQ',
    description: 'Answers to the questions customers keep asking.',
    pickContext: withItems(),
    schema: [
      layoutField([
        { value: 'accordion', label: 'Accordion' },
        { value: 'beside', label: 'Heading beside' },
        { value: 'open', label: 'All open, two columns' },
      ]),
      { id: 'eyebrow', type: 'text', label: 'Label above heading', default: '' },
      { id: 'heading', type: 'text', label: 'Heading', default: 'Questions and answers' },
      {
        id: 'items', type: 'items', label: 'Questions', noun: 'question', max: MAX_ITEMS,
        fields: [
          { key: 'title', label: 'Question', kind: 'text' },
          { key: 'text', label: 'Answer', kind: 'textarea' },
        ],
        default: [
          { title: 'How long does delivery take?', text: 'Orders in town arrive the same day. Elsewhere in Kenya, allow two to three days.' },
          { title: 'Can I pay on delivery?', text: 'Yes. Pay by M-Pesa or cash when your order arrives.' },
          { title: 'Can I return an item?', text: 'Tell us within 7 days and we will swap it or refund you.' },
        ],
      },
    ],
  },
  testimonials: {
    file: 'testimonials',
    shared: true,
    label: 'Testimonials',
    description: 'Your published reviews: quotes, or screenshots of customers\' messages.',
    // Reviews come from Store → Reviews (lib/testimonial-reviews.ts), not from the section. With none
    // yet, the Editor shows marked samples so the layouts can be tried; a visitor sees nothing.
    pickContext: (ctx, settings) => {
      const max = Math.min(MAX_TESTIMONIALS, Math.max(1, Number(settings?.count) || 6))
      const real = (ctx.reviews ?? []).slice(0, max)
      if (real.length > 0 || !ctx.placeholders) return { store: ctx.store, items: real, sample: false }
      return { store: ctx.store, items: SAMPLE_TESTIMONIALS, sample: true }
    },
    schema: [
      layoutField([
        { value: 'cards', label: 'Cards' },
        { value: 'quote', label: 'One big quote' },
        { value: 'chats', label: 'Chat screenshots' },
      ]),
      { id: 'eyebrow', type: 'text', label: 'Label above heading', default: '' },
      { id: 'heading', type: 'text', label: 'Heading', default: 'What customers say' },
      {
        id: 'count', type: 'select', label: 'How many', default: '6',
        options: [{ value: '3', label: '3' }, { value: '6', label: '6' }, { value: '9', label: '9' }, { value: '12', label: '12' }],
      },
    ],
  },
  contact: {
    file: 'contact',
    shared: true,
    label: 'Order on WhatsApp',
    description: 'A clear way to reach you: WhatsApp, a call, or a link, with your hours.',
    pickContext: (ctx, settings) => ({ store: ctx.store, contact_href: contactHref(settings ?? {}, ctx.store as never) }),
    schema: [
      layoutField([
        { value: 'centred', label: 'Centred' },
        { value: 'beside', label: 'Side by side' },
        { value: 'photo', label: 'With photo and hours' },
      ]),
      { id: 'heading', type: 'text', label: 'Heading', default: 'Order on WhatsApp' },
      { id: 'text', type: 'textarea', label: 'Text', default: 'Send us a message with what you want and we will confirm price and delivery.' },
      {
        id: 'action', type: 'select', label: 'Button', default: 'whatsapp',
        options: [{ value: 'whatsapp', label: 'WhatsApp' }, { value: 'call', label: 'Call' }, { value: 'link', label: 'Link' }],
      },
      {
        id: 'phone', type: 'text', label: 'Number', default: '', placeholder: 'Your WhatsApp in Socials',
        showIf: { field: 'action', in: ['whatsapp', 'call', ''] },
      },
      { id: 'buttonUrl', type: 'text', label: 'Button link', default: '', showIf: { field: 'action', in: ['link'] } },
      { id: 'buttonText', type: 'text', label: 'Button text', default: 'Chat on WhatsApp' },
      { id: 'hours', type: 'textarea', label: 'Hours', default: '' , placeholder: 'Mon to Sat, 8am to 7pm' },
      { id: 'location', type: 'text', label: 'Where you are', default: '', placeholder: 'Moi Avenue, Nairobi' },
      { id: 'image', type: 'image', label: 'Photo', showIf: { field: 'layout', in: ['photo'] } },
    ],
  },
  location: {
    file: 'location',
    shared: true,
    label: 'Location',
    description: 'Your address and hours beside a map.',
    pickContext: (ctx, settings) => ({ store: ctx.store, map: mapUrls(settings?.address) }),
    schema: [
      { id: 'eyebrow', type: 'text', label: 'Label above heading', default: 'Visit us' },
      { id: 'heading', type: 'text', label: 'Heading', default: 'Find us' },
      { id: 'address', type: 'textarea', label: 'Address', default: '', placeholder: 'Shop 12, Moi Avenue, Nairobi' },
      { id: 'hours', type: 'textarea', label: 'Hours', default: '', placeholder: 'Mon to Sat, 8am to 7pm' },
      ...button,
    ],
  },
  logos: {
    file: 'logos',
    shared: true,
    plan: 'hobby',
    label: 'Logos',
    description: 'Brands you stock, press that covered you, or partners.',
    pickContext: withItems(24),
    schema: [
      layoutField([
        { value: 'row', label: 'Row' },
        { value: 'scroll', label: 'Scrolling' },
        { value: 'grid', label: 'Grid' },
      ]),
      { id: 'eyebrow', type: 'text', label: 'Label above heading', default: '' },
      { id: 'heading', type: 'text', label: 'Heading', default: 'Brands we stock' },
      {
        id: 'items', type: 'items', label: 'Logos', noun: 'logo', max: 24,
        fields: [
          { key: 'image', label: 'Logo', kind: 'image' },
          { key: 'title', label: 'Name (read aloud to blind visitors)', kind: 'text' },
          { key: 'buttonUrl', label: 'Link', kind: 'url' },
        ],
      },
    ],
  },
  video: {
    file: 'video',
    shared: true,
    plan: 'hobby',
    label: 'Video',
    description: 'YouTube or TikTok videos: one big, one beside text, or a row of reels.',
    pickContext: (ctx, settings) => {
      const links = settings?.layout === 'reels'
        ? cleanItems(settings?.items, 4).map((i) => ({ url: i.buttonUrl ?? i.text, title: i.title }))
        : [{ url: settings?.url, title: settings?.heading }]
      const videos = links.flatMap((l) => {
        const e = videoEmbed(l.url)
        return e ? [{ ...e, title: typeof l.title === 'string' ? l.title : '' }] : []
      })
      return { store: ctx.store, videos }
    },
    schema: [
      layoutField([
        { value: 'full', label: 'Full width' },
        { value: 'beside', label: 'Beside text' },
        { value: 'reels', label: 'Reels row' },
      ]),
      { id: 'url', type: 'text', label: 'YouTube or TikTok link', default: '', placeholder: 'https://youtu.be/…', showIf: { field: 'layout', in: ['full', 'beside'] } },
      {
        id: 'items', type: 'items', label: 'Reels', noun: 'reel', max: 4, showIf: { field: 'layout', in: ['reels'] },
        fields: [
          { key: 'text', label: 'YouTube Shorts or TikTok link', kind: 'text', placeholder: 'https://www.tiktok.com/@you/video/…' },
          { key: 'title', label: 'Caption', kind: 'text' },
        ],
      },
      { id: 'eyebrow', type: 'text', label: 'Label above heading', default: '' },
      { id: 'heading', type: 'text', label: 'Heading', default: 'See it in action' },
      { id: 'text', type: 'textarea', label: 'Text', default: '' },
      { ...button[0], showIf: { field: 'layout', in: ['beside'] } },
      { ...button[1], showIf: { field: 'layout', in: ['beside'] } },
    ],
  },
  promo: {
    file: 'promo',
    shared: true,
    plan: 'hobby',
    label: 'Promo',
    description: 'A sale or offer, with a countdown and a code. Hides itself when it ends.',
    pickContext: (ctx, settings) => ({ store: ctx.store, ...promoEnds(settings?.ends_at) }),
    schema: [
      layoutField([
        { value: 'countdown', label: 'Countdown' },
        { value: 'offer', label: 'Offer with photo' },
        { value: 'banner', label: 'Code banner' },
      ]),
      { id: 'eyebrow', type: 'text', label: 'Label above heading', default: 'Limited time' },
      { id: 'heading', type: 'text', label: 'Heading', default: '20% off everything this weekend' },
      { id: 'text', type: 'textarea', label: 'Text', default: 'Use the code at checkout.' },
      { id: 'code', type: 'text', label: 'Discount code', default: '' },
      { id: 'ends_at', type: 'datetime', label: 'Ends (Nairobi time)', hint: 'Optional. The promo hides itself once this passes.' },
      { id: 'image', type: 'image', label: 'Photo', showIf: { field: 'layout', in: ['offer'] } },
      { id: 'buttonText', type: 'text', label: 'Button text', default: 'Shop the sale' },
      { id: 'buttonUrl', type: 'text', label: 'Button link', default: '#products' },
    ],
  },
  'shop-look': {
    file: 'shop-look',
    shared: true,
    plan: 'pro',
    label: 'Shop the look',
    description: 'One photo with the products in it marked, each a link to buy.',
    pickContext: (ctx, settings) => ({ store: ctx.store, looks: shopLooks(settings?.items, ctx.products) }),
    schema: [
      layoutField([
        { value: 'dots', label: 'Dots on photo' },
        { value: 'list', label: 'Photo with product list' },
      ]),
      { id: 'eyebrow', type: 'text', label: 'Label above heading', default: '' },
      { id: 'heading', type: 'text', label: 'Heading', default: 'Shop the look' },
      { id: 'image', type: 'image', label: 'Photo' },
      {
        id: 'items', type: 'items', label: 'Products in the photo', noun: 'product', max: MAX_ITEMS,
        fields: [
          { key: 'product', label: 'Product', kind: 'product' },
          { key: 'x', label: 'Where it is', kind: 'point' },
        ],
      },
    ],
  },
  signup: {
    file: 'signup',
    shared: true,
    label: 'Sign-up',
    description: 'Collect emails or WhatsApp numbers for your list. You see them under Sign-ups.',
    pickContext: (ctx) => ({ store: ctx.store }),
    schema: [
      layoutField([
        { value: 'email', label: 'Email' },
        { value: 'whatsapp', label: 'WhatsApp list' },
      ]),
      { id: 'heading', type: 'text', label: 'Heading', default: 'Hear about new arrivals first' },
      { id: 'text', type: 'textarea', label: 'Text', default: 'New stock, offers and restocks, a few times a month.' },
      { id: 'buttonText', type: 'text', label: 'Button text', default: 'Sign up' },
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

/** Catalogue data a page render may need; each is one query (lib/../store-home.tsx). */
export type CatalogNeed = 'products' | 'featured' | 'collections' | 'services'

/**
 * Which catalogue data each section's pickContext reads. A page loads only what its sections need,
 * so an About or FAQ page does not pull the whole catalogue. sections.test.ts checks this against
 * every pickContext, so a section that starts reading ctx.products must be listed here.
 */
export const SECTION_CATALOG_NEEDS: Partial<Record<SectionType, readonly CatalogNeed[]>> = {
  hero: ['products'],
  collections: ['collections'],
  featured: ['products', 'featured'],
  'all-products': ['products'],
  services: ['services'],
  'shop-look': ['products'],
}

export function catalogNeeds(sections: readonly { type: string }[]): Set<CatalogNeed> {
  const needs = new Set<CatalogNeed>()
  for (const s of sections) for (const n of SECTION_CATALOG_NEEDS[s.type as SectionType] ?? []) needs.add(n)
  return needs
}
