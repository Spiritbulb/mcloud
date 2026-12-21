import assert from 'node:assert/strict'
import { SECTION_REGISTRY, DEFAULT_HOME_SECTIONS, defaultHomeSections, SECTION_CATALOG_NEEDS, catalogNeeds } from './sections'

const ctx = {
  store: { slug: 's' },
  products: [{ id: 'p1' }],
  collections: [{ id: 'c1' }],
  featuredProducts: [{ id: 'p1' }],
}

// Every type names a section FILE; the theme folder is chosen at render time
// (lib/store-themes.ts). Classic must ship every file, as it is the fallback.
import { hasTemplate } from '@mcloud/liquid'
for (const [type, def] of Object.entries(SECTION_REGISTRY)) {
  assert.ok(!def.file.includes('/'), `${type} names a bare file`)
  assert.ok(hasTemplate(`classic/sections/${def.file}`), `${type} has a classic template`)
}
assert.equal(SECTION_REGISTRY.hero.file, 'hero')
assert.equal(SECTION_REGISTRY.collections.file, 'collections-grid')
assert.equal(SECTION_REGISTRY.featured.file, 'featured-products')
assert.equal(SECTION_REGISTRY['all-products'].file, 'all-products')

// The hero gets the store and `slides`, the whole hero model, with defaults substituted in.
const heroCtx = SECTION_REGISTRY.hero.pickContext({
  ...ctx,
  store: { slug: 's', name: 'Test Store', settings: {} },
} as any) as any
assert.deepEqual(Object.keys(heroCtx).sort(), ['extra_layout', 'slides', 'store'])
assert.equal(heroCtx.extra_layout, '', 'an ordinary hero uses no shared layout')
assert.equal(heroCtx.slides.length, 1, 'a store with no heroSlides still gets one slide')
assert.equal(heroCtx.slides[0].title, 'Test Store', 'which DISPLAYS the store name')
assert.deepEqual(Object.keys(SECTION_REGISTRY.collections.pickContext(ctx)).sort(), ['collections', 'store'])
const feat = SECTION_REGISTRY.featured.pickContext(ctx)
assert.deepEqual((feat as any).products, ctx.featuredProducts, 'featured maps featuredProducts -> products')
// Picked products: the merchant's order, from every active product; a missing pick drops out
const productsOf = (c: unknown) => (c as { products: unknown[] }).products
const pickCtx = { ...ctx, products: [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }], featuredProducts: [{ id: 'p1' }] }
assert.deepEqual(
  productsOf(SECTION_REGISTRY.featured.pickContext(pickCtx, { productIds: ['p3', 'gone', 'p2'] })),
  [{ id: 'p3' }, { id: 'p2' }],
  'featured shows picked products in order and skips missing ones',
)
assert.deepEqual(
  productsOf(SECTION_REGISTRY.featured.pickContext(pickCtx, { productIds: [] })),
  pickCtx.featuredProducts,
  'no picks -> the old behaviour',
)
assert.ok(SECTION_REGISTRY.featured.schema?.some((f) => f.id === 'productIds' && f.type === 'products'), 'featured declares the picker')
const all = SECTION_REGISTRY['all-products'].pickContext(ctx)
assert.deepEqual((all as any).products, ctx.products, 'all-products maps products -> products')

assert.deepEqual(defaultHomeSections().map(s => s.type), ['hero', 'collections', 'featured', 'services', 'all-products'])

// back-compat constant still equals the shop set
assert.deepEqual(DEFAULT_HOME_SECTIONS.map(s => s.type), ['hero', 'collections', 'featured', 'services', 'all-products'])

console.log('sections.test.ts: all assertions passed')

// ── SP6: every section declares a label and a schema ──
import type { SettingField } from '@mcloud/verticals'

const EXPECTED_DEFAULTS: Record<string, { heading?: string; eyebrow?: string }> = {
  collections:     { heading: 'Shop by Category',  eyebrow: 'Collections' },
  featured:        { heading: 'Top Picks',         eyebrow: 'Featured Collection' },
  'all-products':  { heading: 'Browse Everything', eyebrow: 'All Products' },
}

for (const [type, def] of Object.entries(SECTION_REGISTRY)) {
  assert.ok(def.label && def.label.length > 0, `${type} has a human label for the rail`)

  const ids = (def.schema ?? []).map((f: SettingField) => f.id)
  assert.equal(new Set(ids).size, ids.length, `${type} field ids are unique`)

  const expected = EXPECTED_DEFAULTS[type]
  if (!expected) continue

  for (const [fieldId, want] of Object.entries(expected)) {
    const field = (def.schema ?? []).find((f: SettingField) => f.id === fieldId)
    assert.ok(field, `${type} declares a "${fieldId}" field`)
    // This is the guard that stops every existing store's headings changing:
    // the schema default MUST equal what the template hardcodes today.
    assert.equal(
      (field as any).default, want,
      `${type}.${fieldId} default must equal the template's current string`,
    )
  }
}

console.log('sections.test.ts: SP6 schema assertions passed')

// ── Layout variants are schema, so the Editor's form grows with no admin code ──
//
// A `default` MUST be the value the template used before the option existed.
const field = (type: keyof typeof SECTION_REGISTRY, id: string) => {
  const f = SECTION_REGISTRY[type].schema?.find((x) => x.id === id)
  assert.ok(f && f.type === 'select', `${type}.${id} is a select field`)
  return f
}
assert.equal(field('hero', 'layout').default, 'full', 'hero layout defaults to full-bleed')
assert.deepEqual(field('hero', 'layout').options.map((o) => o.value), ['full', 'split', 'minimal', 'spotlight', 'slideshow', 'editorial', 'collage', 'strip', 'video'])
assert.equal(field('hero', 'height').default, 'standard')
for (const t of ['featured', 'all-products'] as const) {
  assert.equal(field(t, 'columns').default, 'auto', `${t} columns default to auto`)
  assert.equal(field(t, 'card_style').default, 'flat', `${t} cards default to flat (no border, no shadow: the original)`)
}
assert.equal(field('collections', 'columns').default, 'auto')

// The colour scheme and visibility toggle are common to every section, declared once.
import { COMMON_SECTION_SCHEMA, defaultSchemeFor } from './sections'
import { colorSystemFromLegacy } from './color-legacy-logic'
assert.deepEqual(COMMON_SECTION_SCHEMA.map((f) => f.id), ['color_scheme', 'hidden'])
assert.equal(COMMON_SECTION_SCHEMA[0].type, 'scheme')
assert.equal(COMMON_SECTION_SCHEMA[1].type, 'toggle')
// Unset scheme: the hero keeps its old band, everything else sits on the page.
assert.equal(defaultSchemeFor('hero', colorSystemFromLegacy(null, undefined)), 'dark')
assert.equal(defaultSchemeFor('featured', { ...colorSystemFromLegacy(null, undefined), page: 'soft' }), 'soft')
// Split and minimal heroes always put their copy on the page, not on the band: unset, they follow the page.
{
  const sys = { ...colorSystemFromLegacy(null, undefined), page: 'soft' }
  assert.equal(defaultSchemeFor('hero', sys, { layout: 'split' }), 'soft')
  assert.equal(defaultSchemeFor('hero', sys, { layout: 'minimal' }), 'soft')
  assert.equal(defaultSchemeFor('hero', sys, { layout: 'full' }), 'dark')
  assert.equal(defaultSchemeFor('hero', sys, { layout: '"><x' }), 'dark', 'an unknown layout renders as full')
}
// Darken photo defaults to the overlay each layout always drew.
assert.equal(field('hero', 'overlay').default, 'light')
console.log('sections.test.ts: layout variant schema assertions passed')

// A page loads only the catalogue data its sections declare (SECTION_CATALOG_NEEDS). Every section whose
// pickContext reads ctx.products / featuredProducts / collections / services must declare it, or it
// would render empty on a page with no other catalogue section.
{
  const fieldNeed = { products: 'products', featuredProducts: 'featured', collections: 'collections', services: 'services' } as const
  for (const [type, def] of Object.entries(SECTION_REGISTRY)) {
    const src = def.pickContext.toString()
    const declared = new Set<string>(SECTION_CATALOG_NEEDS[type as keyof typeof SECTION_CATALOG_NEEDS] ?? [])
    for (const [field, need] of Object.entries(fieldNeed)) {
      if (new RegExp(`ctx\\.${field}\\b`).test(src)) assert.ok(declared.has(need), `${type} reads ctx.${field} but does not declare '${need}'`)
    }
  }
  assert.deepEqual([...catalogNeeds([{ type: 'faq' }, { type: 'contact' }])], [])
  assert.deepEqual([...catalogNeeds([{ type: 'featured' }, { type: 'services' }])].sort(), ['featured', 'products', 'services'])
}
