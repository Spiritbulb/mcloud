import assert from 'node:assert/strict'
import { VERTICALS, getVertical, isVerticalId } from './index'

// One vertical: shop.
assert.deepEqual(Object.keys(VERTICALS), ['shop'])
assert.equal(isVerticalId('shop'), true)
assert.equal(isVerticalId('ngo'), false)
assert.equal(isVerticalId('events'), false)
assert.equal(isVerticalId(''), false)

// getVertical never throws and always resolves to the shop: a store row still typed
// `ngo` or `events` (the code ships before the migration deletes them) is a shop.
for (const type of ['shop', 'ngo', 'events', 'bogus', null, undefined]) {
  assert.equal(getVertical(type).id, 'shop', String(type))
}

assert.equal(VERTICALS.shop.label, 'Shop')
assert.ok(!('commerce' in VERTICALS.shop), 'no commerce flag')

// shop default pages: one Home page with the shop sections in order
const shopHome = VERTICALS.shop.defaultPages.find(p => p.slug === '')
assert.ok(shopHome, 'shop has a home page (slug "")')
assert.equal(shopHome.title, 'Home')
assert.equal(shopHome.position, 0)
assert.deepEqual(shopHome.sections.map(s => s.type), ['hero', 'collections', 'featured', 'services', 'all-products'])

console.log('verticals/index.test.ts: all assertions passed')
