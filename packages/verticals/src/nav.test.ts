import assert from 'node:assert/strict'
import { sectionsFor, ALL_TAB_IDS } from './nav'

const shop = sectionsFor()

const ids = shop.map((s) => s.id)
const tabIds = shop.flatMap((s) => s.tabs.map((t) => t.id))

assert.deepEqual(ids, ['site', 'catalog', 'commerce', 'logistics', 'advanced'])
assert.ok(tabIds.includes('products'), 'has products')
assert.ok(tabIds.includes('customers'), 'has customers')
assert.ok(tabIds.includes('reach'), 'has the Reach marketplace tab')
assert.ok(tabIds.includes('editor'), 'has the Editor')
assert.ok(tabIds.includes('home') && tabIds.includes('general'), 'has overview and general')
for (const gone of ['content', 'appearance']) assert.ok(!tabIds.includes(gone), `no ${gone} tab`)
assert.ok(!(ALL_TAB_IDS as readonly string[]).includes('content'), 'content is not a tab id: its page is gone')

// Every tab shown must be a known tab id, or routing to it 404s.
const KNOWN = new Set<string>(ALL_TAB_IDS)
for (const t of shop.flatMap((s) => s.tabs)) {
  assert.ok(KNOWN.has(t.id), `tab "${t.id}" is in ALL_TAB_IDS`)
}

console.log('nav.test.ts OK')
