import assert from 'node:assert/strict'
import { renderPage } from './render-page'
import { seedSection } from '../app/(merchant)/org/[orgSlug]/[storeSlug]/settings/editor/section-seeds-registry'

const products = [{ id: 'p1', name: 'Kikoi', slug: 'kikoi', price: 900, images: ['k.jpg'] }, { id: 'p2', name: 'Sandals', slug: 'sandals', price: 1200, images: [] }]
for (const themeId of ['classic', 'classic-2', 'soft', 'studio']) {
  const base = {
    store: { id: 's', name: 'Duka', slug: 'duka', currency: 'KES', settings: { themeId } },
    products, collections: [], featuredProducts: [], plan: 'pro' as const,
  }
  const one = (type: string, settings: Record<string, unknown>, over: Record<string, unknown> = {}) =>
    renderPage([{ type, settings }], { ...base, ...over } as never)
  const empty = (html: string) => !/<section/.test(html)

  // Logos
  const logos = await one('logos', { items: [{ image: 'l1.png', title: 'Acme', buttonUrl: 'javascript:x' }, { image: 'l2.png', buttonUrl: 'https://b.co' }] })
  assert.ok(logos.includes('l1.png') && logos.includes('href="https://b.co"') && !logos.includes('javascript:'), `${themeId}: logos`)
  assert.ok((await one('logos', { layout: 'scroll', items: [{ image: 'l.png' }] })).includes('sf-logos__band'))
  // A run narrower than the screen leaves a gap and jumps back: few logos repeat until a run is long enough to loop.
  const band = await one('logos', { layout: 'scroll', items: [{ image: 'l1.png' }, { image: 'l2.png' }] })
  const run = band.split('<ul class="sf-logos__run"')[1]
  assert.ok((run.match(/<li/g) ?? []).length >= 12, `${themeId}: two logos fill a run of twelve`)
  assert.equal((run.match(/<li class="sf-logos__item">/g) ?? []).length, 2, `${themeId}: screen readers hear each logo once`)
  assert.ok(empty(await one('logos', { items: [{ title: 'no image' }] })), `${themeId}: logos with no images render nothing`)

  // Video: embeds come from the parsed id, never the link
  const v = await one('video', { url: 'https://youtu.be/dQw4w9WgXcQ?x="><script>alert(1)</script>' })
  assert.ok(v.includes('src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"') && !v.includes('<script>alert'), `${themeId}: video`)
  assert.ok(empty(await one('video', { url: 'https://evil.com/watch?v=dQw4w9WgXcQ' })), `${themeId}: a non-video link embeds nothing`)
  const reels = await one('video', { layout: 'reels', items: [
    { text: 'https://www.tiktok.com/@d/video/7234567890123456789' }, { text: 'https://youtube.com/shorts/dQw4w9WgXcQ' },
    { text: 'nope' }, { text: 'https://youtu.be/aaaaaaaaaaa' }, { text: 'https://youtu.be/bbbbbbbbbbb' }, { text: 'https://youtu.be/ccccccccccc' },
  ] })
  assert.equal((reels.match(/<iframe/g) ?? []).length, 3, `${themeId}: reels take the first four items, skipping a bad link`)
  assert.ok(reels.includes('https://www.tiktok.com/embed/v2/7234567890123456789'))
  const captioned = await one('video', { layout: 'reels', items: [
    { text: 'https://youtu.be/aaaaaaaaaaa', title: 'Unboxing the <b>sour</b> mix' }, { text: 'https://youtu.be/bbbbbbbbbbb' },
  ] })
  assert.ok(captioned.includes('<p class="sf-video__caption">Unboxing the &lt;b&gt;sour&lt;/b&gt; mix</p>'), `${themeId}: a reel shows its caption, escaped`)
  assert.equal((captioned.match(/sf-video__caption/g) ?? []).length, 1, `${themeId}: a reel without a caption shows none`)

  // Promo: seed renders, ended promo renders nothing, a future end carries the countdown
  assert.ok((await one('promo', seedSection('promo').settings)).includes('sf-promo--countdown'), `${themeId}: promo seed`)
  assert.ok(empty(await one('promo', { heading: 'Sale', ends_at: '2020-01-01T10:00' })), `${themeId}: an ended promo is gone`)
  const live = await one('promo', { heading: 'Sale', ends_at: '2099-01-01T10:00', code: 'KARIBU10' })
  assert.ok(live.includes('data-sf-ends="2099-01-01T07:00:00.000Z"') && live.includes('data-sf-copy="KARIBU10"'), `${themeId}: countdown and code`)
  assert.ok((await one('promo', { heading: 'Sale', layout: 'banner', code: 'X' })).includes('sf-promo--banner'))

  // Shop the look: dots placed in percent, missing products dropped
  const look = await one('shop-look', { image: 'look.jpg', items: [{ product: 'p1', x: 20, y: 130 }, { product: 'gone' }, { product: 'p2' }] })
  assert.ok(look.includes('left: 20%; top: 100%') && look.includes('left: 50%; top: 50%'), `${themeId}: dots`)
  assert.equal((look.match(/class="sf-look__dot"/g) ?? []).length, 2)
  assert.ok(empty(await one('shop-look', { items: [{ product: 'p1' }] })), `${themeId}: no photo, nothing`)

  // Below the plan: nothing for visitors, the section and a note in the Editor
  assert.ok(empty(await one('shop-look', { image: 'look.jpg', items: [{ product: 'p1' }] }, { plan: 'hobby' })), `${themeId}: Shop the look needs Pro`)
  assert.ok(empty(await one('logos', { items: [{ image: 'l.png' }] }, { plan: 'free' })), `${themeId}: Logos need Hobby`)
  const tried = await one('logos', { items: [{ image: 'l.png' }] }, { plan: 'free', placeholders: true })
  assert.ok(tried.includes('l.png') && tried.includes('Logos needs the Hobby plan'), `${themeId}: tried in the Editor`)
}
console.log('paid-sections.test.ts: all assertions passed')
