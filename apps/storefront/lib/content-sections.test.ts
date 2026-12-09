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
  const one = (type: string, settings?: Record<string, unknown>) => renderPage([{ type, settings }], ctx)
  const inner = (html: string) => html.replace(/^<div class="min-h-screen"><div [^>]*>/, '').replace(/<\/div><\/div>$/, '')

  // A freshly added section looks finished: its seed content renders.
  for (const type of NEW) {
    const seeded = seedSection(type)
    if (type === 'location') seeded.settings.address = 'Moi Avenue, Nairobi'
    const html = await one(type, seeded.settings)
    assert.ok(html.includes(`sf-${type}`), `${themeId}: ${type} renders its seed`)
  }

  // Empty: nothing for a visitor, a note in the Editor
  for (const [type, settings] of [
    ['story', { heading: '', text: '' }], ['columns', { items: [] }], ['faq', {}], ['testimonials', { items: [{ title: 'No quote' }] }],
    ['contact', { heading: '', action: 'link', buttonUrl: '' }], ['location', { address: '  ' }],
  ] as const) {
    assert.equal(inner(await one(type, settings)).trim(), '', `${themeId}: an empty ${type} renders nothing`)
    const editor = await renderPage([{ type, settings }], { ...ctx, placeholders: true })
    assert.ok(editor.includes('data-sf-placeholder'), `${themeId}: an empty ${type} shows the Editor note`)
  }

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
  assert.ok((await one('testimonials', { layout: 'quote', items: [{ text: 'a' }, { text: 'b' }] })).includes('data-sf-rotate'))
  assert.ok((await one('testimonials', { layout: 'chats', items: [{ image: 'c.png', title: 'Joy' }] })).includes('c.png'))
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
