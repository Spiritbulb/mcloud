import assert from 'node:assert/strict'
import { cleanItems, contactHref, mapUrls, whatsappDigits } from './section-context'

// WhatsApp numbers as merchants type them
assert.equal(whatsappDigits('0712 345 678'), '254712345678')
assert.equal(whatsappDigits('+254 712-345-678'), '254712345678')
assert.equal(whatsappDigits('254112345678'), '254112345678')
assert.equal(whatsappDigits('712345678'), '254712345678')
assert.equal(whatsappDigits('https://wa.me/254712345678'), '254712345678')
assert.equal(whatsappDigits('call me'), null)
assert.equal(whatsappDigits(undefined), null)

// The contact button: the section's own number, else the store's WhatsApp
const store = { settings: { socialLinks: { whatsapp: '0700000001' } } }
assert.equal(contactHref({ action: 'whatsapp' }, store), 'https://wa.me/254700000001')
assert.equal(contactHref({ action: 'whatsapp', phone: '0711111111' }, store), 'https://wa.me/254711111111')
assert.equal(contactHref({ action: 'whatsapp' }, { settings: {} }), '', 'no number anywhere: no button')
assert.equal(contactHref({ action: 'call', phone: '0711 111 111' }, store), 'tel:+254711111111')
assert.equal(contactHref({ action: 'link', buttonUrl: 'javascript:alert(1)' }, store), '')
assert.equal(contactHref({ action: 'link', buttonUrl: 'https://x.co' }, store), 'https://x.co')
assert.equal(contactHref({}, store), 'https://wa.me/254700000001', 'WhatsApp is the default action')

// The map: built from the address text, encoded, no key
assert.deepEqual(mapUrls('Moi Avenue, Nairobi & "CBD"'), {
  embed: 'https://www.google.com/maps?q=Moi%20Avenue%2C%20Nairobi%20%26%20%22CBD%22&output=embed',
  link: 'https://www.google.com/maps/search/?api=1&query=Moi%20Avenue%2C%20Nairobi%20%26%20%22CBD%22',
})
assert.equal(mapUrls('   '), null)
assert.equal(mapUrls(42), null)

// Items: objects only, capped, links checked
const many = Array.from({ length: 30 }, (_, i) => ({ title: `Q${i}` }))
assert.equal(cleanItems(many, 12).length, 12)
assert.deepEqual(cleanItems([null, 'x', { title: 'A', buttonUrl: 'javascript:x' }, { title: 'B', buttonUrl: 'wa.me/2547' }], 12), [
  { title: 'A', buttonUrl: '' },
  { title: 'B', buttonUrl: 'https://wa.me/2547' },
])
assert.deepEqual(cleanItems(undefined, 12), [])
assert.deepEqual(cleanItems([{ x: 140, y: -3, stars: 9 }], 12), [{ x: 100, y: 0, stars: 5 }], 'positions and stars are clamped')
assert.deepEqual(cleanItems([{ stars: 2.5 }, { stars: '4' }], 12), [{ stars: 3 }, { stars: undefined }], 'stars are whole numbers (a Liquid range over 2.5 would fail the page)')
console.log('section-context.test.ts: all assertions passed')

// ── Hero extras: which shared layout draws, and only when it has what it needs ──
import { heroExtras, SAMPLE_VIDEO, SAMPLE_POSTER } from './section-context'
const products = [{ id: 'p1', name: 'Kiondo', slug: 'kiondo', price: 1500, images: ['k.jpg'] }]
const base = { products, store: { settings: { socialLinks: { whatsapp: '0712345678' } } }, slides: [{ image: 's1.jpg' }, { image: '' }], plan: 'free' as const, preview: false }
const hx = (settings: Record<string, unknown>, over = {}) => heroExtras({ ...base, ...over, settings })

assert.equal(hx({}).extra_layout, '', 'the old layouts are drawn by each theme')
assert.equal(hx({ layout: 'split' }).extra_layout, '')
assert.equal(hx({ layout: 'slideshow' }).extra_layout, '', 'slideshow is the full layout')
const spot = hx({ layout: 'spotlight', spotlight: ['p1'] })
assert.equal(spot.extra_layout, 'spotlight')
assert.equal((spot.spotlight as { name: string }).name, 'Kiondo')
assert.equal(spot.whatsapp_order, 'https://wa.me/254712345678?text=Hi%2C%20I%20would%20like%20to%20order%20Kiondo')
assert.equal(hx({ layout: 'spotlight', spotlight: ['gone'] }).extra_layout, '', 'a deleted product: the theme draws its own layout')
assert.equal(hx({ layout: 'spotlight' }).extra_layout, '')
assert.equal(hx({ layout: 'editorial' }).extra_layout, 'editorial')
assert.equal(hx({ layout: 'collage' }).extra_layout, 'collage')
assert.equal(hx({ layout: 'collage' }, { slides: [{ image: '' }] }).extra_layout, '', 'a collage needs at least one photo')
const strip = hx({ layout: 'strip', strip: [{ title: 'Free delivery' }, { title: '' }, ...Array.from({ length: 10 }, () => ({ title: 'x' }))] })
assert.equal(strip.extra_layout, 'strip')
assert.equal((strip.strip as unknown[]).length, 8, 'strip messages: blank dropped, at most 8')
assert.equal(hx({ layout: 'strip', strip: [] }).extra_layout, '', 'a strip with no messages is text only')

// Video: the store's clip (Pro), the sample in the Editor below Pro, poster always present
const pro = { plan: 'pro' as const }
const v = hx({ layout: 'video', video: 'https://app.mcloud.co.ke/api/media/store-assets/x/clip.mp4', poster: 'p.jpg' }, pro)
assert.deepEqual([v.extra_layout, v.hero_video, v.hero_poster], ['video', 'https://app.mcloud.co.ke/api/media/store-assets/x/clip.mp4', 'p.jpg'])
assert.equal(hx({ layout: 'video', poster: 'p.jpg' }, pro).extra_layout, '', 'no clip yet: full layout')
assert.equal(hx({ layout: 'video', video: 'javascript:x', poster: 'p.jpg' }, pro).extra_layout, '', 'a bad clip link is no clip')
assert.equal(hx({ layout: 'video', video: 'https://x/c.mp4' }, pro).hero_poster, 's1.jpg', 'no poster: the first slide photo')
const sample = hx({ layout: 'video' }, { preview: true })
assert.deepEqual([sample.extra_layout, sample.hero_video, sample.hero_poster], ['video', SAMPLE_VIDEO, SAMPLE_POSTER])
assert.equal(hx({ layout: 'video', video: 'https://x/clip.mp4' }, { preview: true, plan: 'hobby' }).hero_video, SAMPLE_VIDEO, 'below Pro the Editor shows the sample')
assert.equal(hx({ layout: 'video', video: 'https://x/c.mp4' }, { ...pro, slides: [{ image: '' }] }).extra_layout, '', 'no poster and no photo on the live store: full layout, never the sample poster')
console.log('section-context hero: all assertions passed')

// ── Promo end time (Nairobi local, as the merchant types it) and Shop the look ──
import { promoEnds, shopLooks } from './section-context'
const now = new Date('2026-12-09T09:00:00Z') // 12:00 in Nairobi
assert.deepEqual(promoEnds('2026-12-24T18:00', now), { promo_live: true, ends_at: '2026-12-24T15:00:00.000Z' })
assert.deepEqual(promoEnds('2026-12-24 18:00', now), { promo_live: true, ends_at: '2026-12-24T15:00:00.000Z' })
assert.deepEqual(promoEnds('2026-12-09T11:59', now), { promo_live: false, ends_at: '2026-12-09T08:59:00.000Z' }, 'ended an hour ago')
assert.deepEqual(promoEnds('', now), { promo_live: true, ends_at: '' }, 'no end time: always on')
assert.deepEqual(promoEnds('next friday', now), { promo_live: true, ends_at: '' }, 'unreadable: no countdown')
assert.deepEqual(promoEnds('2026-02-31T10:00', now), { promo_live: true, ends_at: '' }, 'impossible date: no countdown')

const catalog = [{ id: 'p1', name: 'A' }, { id: 'p2', name: 'B' }]
assert.deepEqual(shopLooks([{ product: 'p2', x: 30, y: 140 }, { product: 'gone', x: 1, y: 1 }, { product: 'p1' }], catalog), [
  { product: { id: 'p2', name: 'B' }, x: 30, y: 100 },
  { product: { id: 'p1', name: 'A' }, x: 50, y: 50 },
])
assert.deepEqual(shopLooks(undefined, catalog), [])
console.log('section-context promo/look: all assertions passed')
