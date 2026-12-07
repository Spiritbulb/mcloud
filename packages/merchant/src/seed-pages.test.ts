import assert from 'node:assert/strict'
import { seedPageRows } from './seed-pages'

// shop -> the shop Home page
const shop = seedPageRows('store-2', 'shop')
assert.equal(shop.length, 1, 'one seed page')
assert.equal(shop[0].store_id, 'store-2')
assert.equal(shop[0].slug, '')
assert.equal(shop[0].title, 'Home')
assert.equal(shop[0].position, 0)
assert.equal(shop[0].is_published, true)
assert.deepEqual(shop[0].sections.map(s => s.type), ['hero', 'collections', 'featured', 'services', 'all-products'])

// unknown / null / undefined -> shop set
assert.deepEqual(seedPageRows('s', 'bogus')[0].sections.map(s => s.type), ['hero', 'collections', 'featured', 'services', 'all-products'])
assert.deepEqual(seedPageRows('s', null)[0].sections.map(s => s.type), ['hero', 'collections', 'featured', 'services', 'all-products'])
assert.deepEqual(seedPageRows('s', undefined)[0].sections.map(s => s.type), ['hero', 'collections', 'featured', 'services', 'all-products'])

console.log('seed-pages.test.ts: all assertions passed')
