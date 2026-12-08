import assert from 'node:assert/strict'
import { sectionsFor, ALL_TAB_IDS } from './nav'

// The Reach seller app's groups, so things are in the same place on phone and web
// (docs/superpowers/specs/2026-12-07-reach-dashboard-design.md §3).
const nav = sectionsFor()

assert.deepEqual(nav.map((s) => s.id), ['top', 'sell', 'storefront', 'reach', 'team', 'settings', 'bottom'])
assert.deepEqual(nav.map((s) => s.label ?? ''), ['', 'Sell', 'Your storefront', 'Selling on Reach', 'Team and numbers', 'Settings', ''])

const ids = (id: string) => nav.find((s) => s.id === id)!.tabs.map((t) => t.id)
assert.deepEqual(ids('top'), ['home'])
assert.deepEqual(ids('sell'), ['orders', 'products', 'services', 'customers', 'reviews', 'logistics', 'tracking'])
assert.deepEqual(ids('storefront'), ['brand', 'editor', 'blog', 'domain', 'visit'])
assert.deepEqual(ids('reach'), ['reach'])
assert.deepEqual(ids('team'), ['analytics', 'members'])
assert.deepEqual(ids('settings'), ['general', 'integrations'])
assert.deepEqual(ids('bottom'), ['billing'])

const tab = (id: string) => nav.flatMap((s) => s.tabs).find((t) => t.id === id)!
assert.equal(tab('home').label, 'Home')
assert.equal(tab('brand').label, 'Look', 'brand keeps its URL, labelled Look')
assert.equal(tab('reach').label, 'Reach')
assert.deepEqual([tab('reach').image, tab('reach').imageDark], ['/brand/reach-mark-light.svg', '/brand/reach-mark-dark.svg'], 'the Reach mark, one per theme')
assert.equal(tab('logistics').label, 'Delivery options')
assert.deepEqual([tab('visit').label, tab('visit').external], ['Visit storefront', 'storefront'])
assert.deepEqual([tab('billing').label, tab('billing').external], ['Billing', 'billing'])
for (const id of ['customers', 'blog', 'domain', 'members']) assert.equal(tab(id).plan, 'hobby', id)
for (const id of ['logistics', 'tracking']) assert.equal(tab(id).beta, true, id)
for (const gone of ['content', 'appearance']) assert.ok(!ids('storefront').includes(gone), `no ${gone} tab`)
assert.ok(!(ALL_TAB_IDS as readonly string[]).includes('content'), 'content is not a tab id: its page is gone')

// Every tab shown must be a known tab id, or routing to it 404s.
const KNOWN = new Set<string>(ALL_TAB_IDS)
for (const t of nav.flatMap((s) => s.tabs)) assert.ok(KNOWN.has(t.id), `tab "${t.id}" is in ALL_TAB_IDS`)

console.log('nav.test.ts OK')
