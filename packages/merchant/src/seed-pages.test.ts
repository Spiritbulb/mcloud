import assert from 'node:assert/strict'
import { seedPageRows } from './seed-pages'

// a new store gets the shop Home page
const shop = seedPageRows('store-2')
assert.equal(shop.length, 1, 'one seed page')
assert.equal(shop[0].store_id, 'store-2')
assert.equal(shop[0].slug, '')
assert.equal(shop[0].title, 'Home')
assert.equal(shop[0].position, 0)
assert.equal(shop[0].is_published, true)
assert.deepEqual(shop[0].sections.map(s => s.type), ['hero', 'collections', 'featured', 'services', 'all-products'])


console.log('seed-pages.test.ts: all assertions passed')
