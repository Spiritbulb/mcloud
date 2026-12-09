import assert from 'node:assert/strict'
import { renderPage } from './render-page'
import { defaultSchemeFor } from './sections'
import { colorSystemFromLegacy } from './color-legacy-logic'

const products = [{ id: 'p1', name: 'Kiondo Bag', slug: 'kiondo', price: 1500, compare_at_price: 2000, images: ['k.jpg'] }]
for (const themeId of ['classic', 'classic-2', 'soft', 'studio']) {
  const ctx = (slides: unknown[] = [{ title: 'Hello', image: 'a.jpg', buttonText: 'Shop' }, { title: 'Two', image: 'b.jpg' }]) => ({
    store: { id: 's', name: 'Duka', slug: 'duka', currency: 'KES', settings: { themeId, heroSlides: slides, socialLinks: { whatsapp: '0712345678' } } },
    products, collections: [], featuredProducts: [],
  })
  const hero = (settings: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    renderPage([{ type: 'hero', settings }], { ...ctx(), ...extra } as never)

  // The old layouts are untouched
  assert.ok((await hero({})).includes('sf-hero--full'), `${themeId}: default stays full`)
  assert.ok((await hero({ layout: 'slideshow' })).includes('sf-hero--full'), `${themeId}: slideshow is full`)

  // Spotlight: the product, price, Add to cart, WhatsApp
  const spot = await hero({ layout: 'spotlight', spotlight: ['p1'] })
  assert.ok(spot.includes('sf-hero--spotlight') && spot.includes('Kiondo Bag'), `${themeId}: spotlight`)
  assert.ok(spot.includes('data-sf-add-to-cart') && spot.includes('data-product-id="p1"'))
  assert.ok(spot.includes('href="https://wa.me/254712345678?text=Hi%2C%20I%20would%20like%20to%20order%20Kiondo%20Bag"'), `${themeId}: WhatsApp order link`)
  assert.ok(/<s>[^<]*2,000/.test(spot), `${themeId}: compare-at price struck through`)
  assert.ok((await hero({ layout: 'spotlight' })).includes('sf-hero--minimal'), `${themeId}: spotlight with no product is text only`)

  // Paid layouts on a Pro store
  const pro = { plan: 'pro' }
  assert.ok((await hero({ layout: 'editorial' }, pro)).includes('sf-hx-ed__title'), `${themeId}: editorial`)
  const collage = await hero({ layout: 'collage' }, pro)
  assert.ok(collage.includes('sf-hx-collage__tile--2') && collage.includes('b.jpg'), `${themeId}: collage tiles from slides`)
  const strip = await hero({ layout: 'strip', strip: [{ title: 'Free delivery' }, { title: 'Pay on delivery' }] }, pro)
  assert.ok(strip.includes('sf-hx-strip') && strip.includes('Pay on delivery'), `${themeId}: strip`)
  // A band narrower than the screen leaves a gap and jumps: one message still fills each run.
  const lone = await hero({ layout: 'strip', strip: [{ title: 'Free delivery' }] }, pro)
  const firstRun = lone.split('<ul class="sf-hx-strip__run"')[1]
  assert.ok((firstRun.match(/<li/g) ?? []).length >= 8, `${themeId}: a lone strip message repeats enough to loop`)
  const video = await hero({ layout: 'video', video: 'https://app.mcloud.co.ke/api/media/store-assets/x/c.mp4', poster: 'p.jpg' }, pro)
  assert.ok(video.includes('sf-hero--video') && video.includes('muted loop playsinline') && video.includes('data-src="https://app.mcloud.co.ke/api/media/store-assets/x/c.mp4"'), `${themeId}: video`)
  assert.ok(!/<video[^>]* src=/.test(video), `${themeId}: the clip loads only when the script says so`)

  // Below the plan: visitors get the free form, the Editor gets it in full with a note
  assert.ok((await hero({ layout: 'video', video: 'https://x/c.mp4' }, { plan: 'hobby' })).includes('sf-hero--full'), `${themeId}: video falls back to full`)
  assert.ok((await hero({ layout: 'editorial' })).includes('sf-hero--minimal'), `${themeId}: editorial falls back to text only`)
  const tried = await hero({ layout: 'video' }, { placeholders: true })
  assert.ok(tried.includes('sf-hero--video') && tried.includes('/sample/hero-sample.mp4'), `${themeId}: the Editor previews the sample clip`)
  assert.ok(tried.includes('data-sf-plan-note') && tried.includes('Video background needs the Pro plan'), `${themeId}: with a note`)
  assert.ok(!(await hero({ layout: 'video' }, { placeholders: true, plan: 'pro' })).includes('data-sf-plan-note'), `${themeId}: no note on Pro`)
}

// The hero's default scheme follows where its copy sits
const sys = colorSystemFromLegacy(null, undefined)
assert.equal(defaultSchemeFor('hero', sys, {}), 'dark')
assert.equal(defaultSchemeFor('hero', sys, { layout: 'video' }), 'dark')
assert.equal(defaultSchemeFor('hero', sys, { layout: 'spotlight' }), sys.page)
assert.equal(defaultSchemeFor('hero', sys, { layout: 'editorial' }), sys.page)
assert.equal(defaultSchemeFor('hero', sys, { layout: 'nonsense' }), 'dark')
console.log('hero-layouts.test.ts: all assertions passed')
