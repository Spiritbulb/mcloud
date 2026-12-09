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
console.log('section-context.test.ts: all assertions passed')
