import assert from 'node:assert/strict'
import { renderPage } from './render-page'

const ctx = {
  store: { id: 's', name: 'Test Store', slug: 's', currency: 'KES', settings: {} },
  products: [{ id: 'p1', name: 'Alpha', slug: 'alpha', price: 100, images: [], compare_at_price: null }],
  collections: [{ id: 'c1', name: 'Coll', slug: 'coll', image_url: null, description: null }],
  featuredProducts: [{ id: 'p1', name: 'Alpha', slug: 'alpha', price: 100, images: [], compare_at_price: null }],
}

// renders listed sections in order, wrapped in min-h-screen
const html = await renderPage([{ type: 'hero' }, { type: 'all-products' }], ctx)
assert.ok(html.startsWith('<div class="min-h-screen">'), 'wraps in min-h-screen')
assert.ok(html.trimEnd().endsWith('</div>'), 'closes wrapper')
assert.ok(html.includes('sf-hero'), 'renders hero')
assert.ok(html.includes('Alpha'), 'renders all-products with product')
assert.ok(html.indexOf('sf-hero') < html.indexOf('id="products"'), 'sections in order')

// unknown type is skipped, does not throw, other sections still render
const html2 = await renderPage([{ type: 'bogus' }, { type: 'hero' }], ctx)
assert.ok(html2.includes('sf-hero'), 'skips unknown, renders known')
assert.ok(!html2.includes('bogus'), 'unknown type produces no output')

// a page naming a removed section type (an old draft) renders the rest
const removed = await renderPage([{ type: 'campaigns' }, { type: 'programs' }, { type: 'hero' }, { type: 'all-products' }], ctx)
assert.ok(removed.includes('sf-hero') && removed.includes('Alpha'), 'removed section types are skipped, the rest renders')

// empty sections -> just the wrapper
const empty = await renderPage([], ctx)
assert.ok(empty.includes('min-h-screen'), 'empty page still has wrapper')

console.log('render-page.test.ts: all assertions passed')

// ── SP6: section config arrives as `section`, and does NOT clobber `settings` ──
//
// Five templates open with `assign settings = store.settings`, which shadows any
// section-level `settings`. Verified by running this pipeline: a section-level
// `settings.heading` in programs.liquid is INVISIBLE. So section config must
// arrive under its own name, and the store's settings must keep working.

const ctxSp6: any = {
  store: {
    slug: 's', name: 'N',
    settings: { galleryPhotos: [{ image: 'g.jpg', caption: 'FROM_STORE_SETTINGS' }] },
  },
  products: [], collections: [], featuredProducts: [],
}

// gallery.liquid SHADOWS `settings`. Its heading must still be overridable.
const overridden = await renderPage(
  [{ type: 'gallery', settings: { heading: 'OUR_WORK', eyebrow: 'LOOK' } }],
  ctxSp6,
)
assert.ok(overridden.includes('OUR_WORK'), 'section heading reaches a shadowing template')
assert.ok(overridden.includes('LOOK'), 'section eyebrow reaches a shadowing template')
assert.ok(!overridden.includes('Recent Trails'), 'the default is replaced, not appended')
assert.ok(
  overridden.includes('FROM_STORE_SETTINGS'),
  'the store settings still resolve — `section` must not break `settings`',
)

// No section config: the template renders exactly what it does today.
const bare = await renderPage([{ type: 'gallery' }], ctxSp6)
assert.ok(bare.includes('Recent Trails'), 'falls back to the hardcoded default')
assert.ok(bare.includes('FROM_STORE_SETTINGS'), 'store settings unaffected')

// all-products.liquid does NOT shadow settings — it must work the same way.
const allp = await renderPage([{ type: 'all-products', settings: { heading: 'EVERYTHING' } }], ctx)
assert.ok(allp.includes('EVERYTHING'), 'works in a non-shadowing template too')
assert.ok(!allp.includes('Browse Everything'), 'default replaced')

// An empty string means "use the default", never "render an empty heading".
const blank = await renderPage([{ type: 'all-products', settings: { heading: '' } }], ctx)
assert.ok(blank.includes('Browse Everything'), 'blank falls back to the default')

console.log('render-page.test.ts: SP6 section-namespace assertions passed')

// ── Editor anchors: every section is addressable by its INDEX ──────────────────
//
// The Editor's rail addresses a section as sections[i], and the preview reports
// clicks as that same i. If the two ever disagree, the merchant edits one section
// and a different one changes. So the rendered index must be the index in the
// STORED list.

const anchored = await renderPage([{ type: 'hero' }, { type: 'all-products' }], ctx)
assert.ok(anchored.includes('data-mcloud-section="0"'), 'first section is anchored at 0')
assert.ok(anchored.includes('data-mcloud-section="1"'), 'second section is anchored at 1')

// THE DRIFT BUG: a skipped section must still CONSUME its index. If it did not,
// `hero` here would render as 0 while the rail calls it 1, and clicking the hero
// in the preview would open a section that is not the hero.
const drift = await renderPage([{ type: 'bogus' }, { type: 'hero' }], ctx)
assert.ok(
  drift.includes('data-mcloud-section="1"'),
  'a skipped section still consumes its index — hero is 1, as the rail sees it',
)
assert.ok(!drift.includes('data-mcloud-section="0"'), 'the skipped section emits no anchor')

// The anchor wraps the section, so a click anywhere inside it resolves via
// closest('[data-mcloud-section]').
assert.ok(
  /<div data-mcloud-section="0"[^>]*>\s*<section/.test(anchored),
  'the anchor wraps the section element',
)

console.log('render-page.test.ts: editor anchor assertions passed')

// ── The hero sells ────────────────────────────────────────────────────────────
//
// Every store is a shop: the hero's button scrolls to the products, even when old
// campaign data is still in the render context.

const heroCtx = (campaigns: any[] = []) => ({
  store: { id: 's', name: 'N', slug: 's', currency: 'KES', settings: {} },
  products: [], collections: [], featuredProducts: [], campaigns,
})
const shop = await renderPage([{ type: 'hero' }], heroCtx())
assert.ok(shop.includes('New Arrivals'), 'a shop gets New Arrivals')
assert.ok(shop.includes('Shop now'), 'a shop gets Shop now')
assert.ok(shop.includes('#products'), 'a shop scrolls to its products')
const shopWithData = await renderPage([{ type: 'hero' }], heroCtx([{ id: 'c', title: 'T' }]))
assert.ok(shopWithData.includes('#products') && !shopWithData.includes('sf-donate'), 'old campaign data changes nothing')

console.log('render-page.test.ts: hero assertions passed')

// ── The Editor preview renders exactly what a visitor gets ────────────────────
//
// Editing happens in the Editor's sidebar; the preview only displays. So templates
// take no editing flag and emit no editor markup: the one attribute the preview
// relies on is the section anchor, which every render carries.

const shopStore = (settings: Record<string, unknown>) => ({
  store: { id: 's', name: 'Duka', slug: 's', currency: 'KES', settings },
  products: ctx.products, collections: ctx.collections, featuredProducts: ctx.featuredProducts,
})

const everything = await renderPage(
  [{ type: 'hero' }, { type: 'featured' }, { type: 'collections' }, { type: 'all-products' }, { type: 'gallery' }],
  shopStore({
    heroSlides: [{ title: 'One', image: 'a.jpg' }, { title: 'Two' }],
    galleryPhotos: [{ image: 'g.jpg', caption: '' }],
  }),
)
const editorAttrs = (everything.match(/data-mcloud-[a-z-]+/g) ?? []).filter((a) => a !== 'data-mcloud-section')
assert.deepEqual(editorAttrs, [], 'no editor markup beyond section anchors')
assert.ok(!everything.includes('contenteditable'), 'nothing is editable in place')

// The hero is ONE shape: a legacy store's flat keys render as slide 0.
const heroLegacy = await renderPage([{ type: 'hero' }], shopStore({ heroTitle: 'Our Voices' }))
assert.ok(heroLegacy.includes('Our Voices'), 'a legacy hero renders its title')
const heroBare = await renderPage([{ type: 'hero' }], shopStore({}))
assert.ok(heroBare.includes('Duka'), 'a hero with no title falls back to the store name')

// A single-slide hero has no slide dots; a carousel has one per slide.
assert.ok(!heroLegacy.includes('sf-hero__dot '), 'one slide, no dots')
const carousel = await renderPage([{ type: 'hero' }], shopStore({ heroSlides: [{ title: 'One' }, { title: 'Two' }] }))
assert.equal((carousel.match(/aria-label="Go to slide/g) ?? []).length, 2, 'two slides, two dots')

console.log('render-page.test.ts: preview-equals-visitor assertions passed')

// ── Hidden sections ────────────────────────────────────────────────────────────
//
// A merchant can switch a section off without deleting it (settings.hidden). It
// renders nothing, but like an unknown type it still CONSUMES its index, or the
// rail and the preview would disagree about every section after it.

const hidden = await renderPage([{ type: 'hero', settings: { hidden: true } }, { type: 'all-products' }], ctx)
assert.ok(!hidden.includes('sf-hero'), 'a hidden section renders nothing')
assert.ok(!hidden.includes('data-mcloud-section="0"'), 'and emits no anchor')
assert.ok(hidden.includes('data-mcloud-section="1"'), 'the next section keeps its index')
const shown = await renderPage([{ type: 'hero', settings: { hidden: false } }], ctx)
assert.ok(shown.includes('sf-hero'), 'hidden: false renders normally')

console.log('render-page.test.ts: hidden section assertions passed')

// ── Themes ─────────────────────────────────────────────────────────────────────
//
// A store's theme picks the section templates. A theme that is not released yet
// (or has no template for a section) falls back to Classic, so a hand-set or stale
// themeId can never blank a live store.

const themed = (themeId: unknown) => ({ ...ctx, store: { ...ctx.store, settings: { themeId } } })
const shopPage = [{ type: 'hero' }, { type: 'all-products' }]
const plain = await renderPage(shopPage, ctx)
// Whichever theme has not shipped its templates yet stands in for "unreleased". Once
// every theme ships, the fallback is still pinned by templateKeyFor's own tests.
{
  const { STORE_THEMES: all } = await import('./store-themes')
  const pending = all.find((t) => !t.released)
  if (pending) {
    const unreleased = await renderPage(shopPage, themed(pending.id))
    assert.ok(unreleased.includes('sf-hero') && unreleased.includes('id="products"'), `${pending.id} (unreleased) still renders`)
    assert.equal(unreleased, plain, `${pending.id} (unreleased) renders exactly Classic`)
  }
}
assert.equal(await renderPage(shopPage, themed('bogus')), plain, 'an unknown theme is Classic')
assert.equal(await renderPage(shopPage, themed(undefined)), plain, 'no theme is Classic')

console.log('render-page.test.ts: theme resolution assertions passed')

// ── Every released theme keeps the page contract ───────────────────────────────
import { STORE_THEMES } from './store-themes'
for (const t of STORE_THEMES.filter((x) => x.released && x.id !== 'classic')) {
  const themedShop = { ...ctx, store: { ...ctx.store, settings: { themeId: t.id, galleryPhotos: [{ image: 'g.jpg', caption: '' }] } } }
  const page = await renderPage(
    [{ type: 'hero' }, { type: 'all-products' }, { type: 'gallery' }],
    themedShop,
  )
  assert.ok(page.includes(`sf-t-${t.id}`), `${t.id}: renders its own templates`)
  assert.ok(page.includes('#products') && page.includes('id="products"'), `${t.id}: the hero scrolls to the products`)
  for (const i of [0, 1, 2]) assert.ok(page.includes(`data-mcloud-section="${i}"`), `${t.id}: anchors section ${i}`)

  const shop = { ...ctx, store: { ...ctx.store, settings: { themeId: t.id } } }
  const hiddenHero = await renderPage([{ type: 'hero', settings: { hidden: true } }, { type: 'all-products' }], shop)
  assert.ok(!hiddenHero.includes('sf-hero') && hiddenHero.includes('data-mcloud-section="1"'), `${t.id}: hidden keeps indexes`)
}
console.log('render-page.test.ts: per-theme page contract passed')

// ── Every section wears a colour scheme ─────────────────────────────────────────
import { colorSystemFromLegacy } from './color-legacy-logic'
{
  const colors = colorSystemFromLegacy(null, undefined)
  const page = await renderPage([
    { type: 'hero', settings: {} },
    { type: 'featured', settings: { color_scheme: 'soft' } },
    { type: 'featured', settings: { color_scheme: '"><script>alert(1)</script>' } },
  ], { ...ctx, colors })
  assert.match(page, /data-mcloud-section="0" data-sf-scheme="dark" data-sf-tone="dark"/, 'the hero defaults to the old primary band')
  assert.match(page, /data-mcloud-section="1" data-sf-scheme="soft"/, 'a chosen scheme is worn')
  assert.match(page, /data-mcloud-section="2" data-sf-scheme="light"/, 'an unsafe id falls back to the page scheme')
  assert.ok(!page.includes('<script>alert'), 'a setting never reaches the markup')
  assert.match(page, /sf-hero-card[^>]*data-sf-scheme="light"/, 'the hero card keeps the page scheme')
  const noColors = await renderPage([{ type: 'all-products' }], ctx)
  assert.match(noColors, /data-sf-scheme="light"/, 'a caller without colours gets the default look')
  // Split and minimal heroes have always put their copy on the page background: unset, they stay there.
  const onPage = { ...colors, page: 'soft' }
  for (const layout of ['split', 'minimal']) {
    const html = await renderPage([{ type: 'hero', settings: { layout } }], { ...ctx, colors: onPage })
    assert.match(html, /data-mcloud-section="0" data-sf-scheme="soft"/, `an unset ${layout} hero sits on the page`)
  }
}
console.log('render-page.test.ts: section scheme assertions passed')

// ── Empty sections: a placeholder in the Editor preview only ──
{
  const empty = { ...ctx, collections: [], services: [] }
  const live = await renderPage([{ type: 'collections' }, { type: 'services' }], empty)
  assert.ok(!live.includes('data-sf-placeholder'), 'visitors never see a placeholder')
  const preview = await renderPage([{ type: 'collections' }, { type: 'services' }, { type: 'all-products' }], { ...empty, placeholders: true })
  assert.match(preview, /data-mcloud-section="0"[^>]*>\s*<div data-sf-placeholder[^>]*>[\s\S]*Collections/, 'an empty collections section says so')
  assert.match(preview, /data-mcloud-section="1"[^>]*>\s*<div data-sf-placeholder[^>]*>[\s\S]*Services/, 'an empty services section says so')
  assert.ok(!/data-mcloud-section="2"[^>]*>\s*<div data-sf-placeholder/.test(preview), 'a section with content gets none')
}
console.log('render-page.test.ts: empty section placeholders passed')
