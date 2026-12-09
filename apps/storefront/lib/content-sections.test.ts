import assert from 'node:assert/strict'
import { renderPage } from './render-page'
import { SECTION_REGISTRY } from './sections'
import { seedSection } from '../app/(merchant)/org/[orgSlug]/[storeSlug]/settings/editor/section-seeds-registry'

const NEW = ['story', 'columns', 'faq', 'testimonials', 'contact', 'location'] as const

for (const themeId of ['classic', 'classic-2', 'soft', 'studio']) {
  const ctx = {
    store: { id: 's', name: 'Duka', slug: 'duka', currency: 'KES', settings: { themeId, socialLinks: { whatsapp: '0712345678' } } },
    products: [], collections: [], featuredProducts: [],
  }
  const one = (type: string, settings?: Record<string, unknown>, extra: Record<string, unknown> = {}) => renderPage([{ type, settings }], { ...ctx, ...extra })
  const review = (over: Record<string, unknown> = {}) => ({ text: 'Lovely sweets', title: 'Jane M.', place: 'Nakuru', stars: 5, image: '', ...over })
  const reviews = [review(), review({ text: 'Fast delivery', image: '/api/media/store-assets/s/reviews/chat.png' })]
  const inner = (html: string) => html.replace(/^<div class="min-h-screen"><div [^>]*>/, '').replace(/<\/div><\/div>$/, '')

  // A freshly added section looks finished: its seed content renders.
  for (const type of NEW) {
    const seeded = seedSection(type)
    if (type === 'location') seeded.settings.address = 'Moi Avenue, Nairobi'
    const html = await one(type, seeded.settings, type === 'testimonials' ? { reviews } : {})
    assert.ok(html.includes(`sf-${type}`), `${themeId}: ${type} renders its seed`)
  }

  // Empty: nothing for a visitor, a note in the Editor
  for (const [type, settings] of [
    ['story', { heading: '', text: '' }], ['columns', { items: [] }], ['faq', {}],
    ['contact', { heading: '', action: 'link', buttonUrl: '' }], ['location', { address: '  ' }],
  ] as const) {
    assert.equal(inner(await one(type, settings)).trim(), '', `${themeId}: an empty ${type} renders nothing`)
    const editor = await renderPage([{ type, settings }], { ...ctx, placeholders: true })
    assert.ok(editor.includes('data-sf-placeholder'), `${themeId}: an empty ${type} shows the Editor note`)
  }

  // Testimonials are the store's published reviews. With none: nothing for a visitor, marked samples in the Editor.
  assert.equal(inner(await one('testimonials', {})).trim(), '', `${themeId}: no reviews, no testimonials`)
  const samples = await one('testimonials', {}, { placeholders: true })
  assert.ok(samples.includes('Wanjiku M.') && samples.includes('Sample reviews'), `${themeId}: the Editor shows marked samples`)
  assert.ok(!(await one('testimonials', {}, { reviews })).includes('Sample reviews'), `${themeId}: real reviews carry no sample note`)
  const cards = await one('testimonials', {}, { reviews })
  assert.ok(cards.includes('Lovely sweets') && cards.includes('Nakuru'), `${themeId}: cards quote the review`)
  assert.ok(cards.includes('class="sf-testimonials__shot"') && !cards.includes('sf-testimonials__face'), `${themeId}: a screenshot is shown whole, not as a face`)
  assert.equal((await one('testimonials', { count: '3' }, { reviews: Array.from({ length: 8 }, () => review()) })).match(/sf-testimonials__item/g)?.length, 3)
  const escaped = await one('testimonials', {}, { reviews: [review({ text: '<script>x</script>', title: '<b>J</b>' })] })
  assert.ok(!escaped.includes('<script>x') && !escaped.includes('<b>J'), `${themeId}: review text is escaped`)
  assert.equal(inner(await one('testimonials', { layout: 'chats' }, { reviews: [review()] })).trim(), '', `${themeId}: chats need a screenshot`)

  // Links are checked everywhere a merchant writes one
  const evil = 'javascript:alert(1)'
  for (const html of [
    await one('story', { heading: 'H', buttonText: 'Go', buttonUrl: evil }),
    await one('columns', { items: [{ title: 'A', buttonText: 'Go', buttonUrl: evil }] }),
    await one('location', { address: 'X', buttonText: 'Go', buttonUrl: evil }),
    await one('contact', { heading: 'H', action: 'link', buttonUrl: evil }),
  ]) assert.ok(!/javascript:/i.test(html), `${themeId}: no javascript: link`)
  assert.ok((await one('story', { heading: 'H', buttonText: 'Go', buttonUrl: 'wa.me/254700' })).includes('href="https://wa.me/254700"'))

  // Merchant text is escaped
  const xss = await one('faq', { items: [{ title: '<img src=x onerror=alert(1)>', text: '<script>x</script>' }] })
  assert.ok(!xss.includes('<img src=x') && !xss.includes('<script>x'), `${themeId}: FAQ text is escaped`)

  // Contact falls back to the store's WhatsApp
  assert.ok((await one('contact', { heading: 'Talk to us' })).includes('href="https://wa.me/254712345678"'))
  assert.ok((await one('contact', { heading: 'Call', action: 'call', phone: '0711 000 000' })).includes('href="tel:+254711000000"'))

  // The map is built from the address, with a link that works without the embed
  const map = await one('location', { address: 'Shop 4, Moi Ave & Tom Mboya' })
  assert.ok(map.includes('src="https://www.google.com/maps?q=Shop%204%2C%20Moi%20Ave%20%26%20Tom%20Mboya&amp;output=embed"'), `${themeId}: map embed`)
  assert.ok(map.includes('Open in Google Maps'))

  // Layouts each draw their own markup
  assert.ok((await one('faq', { layout: 'open', items: [{ title: 'Q', text: 'A' }] })).includes('<dl'))
  assert.ok((await one('faq', { items: [{ title: 'Q', text: 'A' }] })).includes('<details'))
  assert.ok((await one('testimonials', { layout: 'quote' }, { reviews })).includes('data-sf-rotate'))
  const chats = await one('testimonials', { layout: 'chats' }, { reviews })
  assert.ok(chats.includes('chat.png') && !chats.includes('Lovely sweets'), `${themeId}: chats show only reviews with a screenshot`)
  assert.ok((await one('columns', { layout: 'steps', items: [{ title: 'A' }, { title: 'B' }] })).includes('sf-columns__num'))
  assert.ok((await one('columns', { items: [{ icon: 'delivery', title: 'A' }] })).includes('<svg class="sf-icon"'))
  assert.ok((await one('story', { layout: 'card', heading: 'H', image: 'p.jpg' })).includes('sf-story--card'))
  assert.ok((await one('story', { layout: 'card', heading: 'H' })).includes('sf-story--text'), 'a photo layout with no photo is text only')

  // Lists are capped at 12
  const many = Array.from({ length: 20 }, (_, i) => ({ title: `Q${i}`, text: 'A' }))
  assert.equal(((await one('faq', { items: many })).match(/<details/g) ?? []).length, 12)
}

// Every new type is registered with a classic template and an addable seed
for (const type of NEW) assert.ok(SECTION_REGISTRY[type], `${type} is registered`)
console.log('content-sections.test.ts: all assertions passed')
