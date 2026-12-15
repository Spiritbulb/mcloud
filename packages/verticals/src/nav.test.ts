import assert from 'node:assert/strict'
import { placesFor, storeSectionsFor, STORE_TAB_IDS, ALL_TAB_IDS } from './nav'

// The Reach seller app's shape, so things are in the same place on phone and web
// (docs/superpowers/specs/2026-12-08-reach-shell-design.md): a few places, and a Store page for the rest.
const places = placesFor()
assert.deepEqual(places.map((t) => t.id), ['home', 'orders', 'products', 'store', 'account'])
assert.deepEqual(places.map((t) => t.label), ['Home', 'Orders', 'Products', 'Store', 'Account'])

const store = storeSectionsFor()
assert.deepEqual(store.map((s) => s.id), ['reach', 'storefront', 'selling', 'team', 'settings', 'plan'])
assert.deepEqual(store.map((s) => s.label), ['Selling on Reach', 'Your storefront', 'Selling', 'Team and numbers', 'Settings', 'Plan and billing'])

const ids = (id: string) => store.find((s) => s.id === id)!.tabs.map((t) => t.id)
assert.deepEqual(ids('reach'), ['reach'])
assert.deepEqual(ids('storefront'), ['brand', 'editor', 'blog', 'domain', 'visit'])
assert.deepEqual(ids('selling'), ['services', 'customers', 'reviews', 'signups', 'logistics', 'tracking'])
assert.deepEqual(ids('team'), ['analytics', 'members'])
assert.deepEqual(ids('settings'), ['general', 'integrations'])
assert.deepEqual(ids('plan'), ['billing'])

const tab = (id: string) => [...places, ...store.flatMap((s) => s.tabs)].find((t) => t.id === id)!
assert.equal(tab('brand').label, 'Look', 'brand keeps its URL, labelled Look')
assert.deepEqual([tab('reach').image, tab('reach').imageDark], ['/brand/reach-mark-light.svg', '/brand/reach-mark-dark.svg'], 'the Reach mark, one per theme')
assert.equal(tab('logistics').label, 'Delivery options')
assert.equal(tab('signups').label, 'Sign-ups')
assert.equal(tab('signups').plan, undefined, 'the sign-up list is on every plan')
assert.deepEqual([tab('visit').label, tab('visit').external], ['Visit storefront', 'storefront'])
assert.deepEqual([tab('billing').label, tab('billing').external], ['Billing', 'billing'])
for (const id of ['customers', 'blog', 'domain', 'members']) assert.equal(tab(id).plan, 'hobby', id)
for (const id of ['logistics', 'tracking']) assert.equal(tab(id).beta, true, id)
for (const gone of ['content', 'appearance']) assert.ok(!ids('storefront').includes(gone), `no ${gone} tab`)
assert.ok(!(ALL_TAB_IDS as readonly string[]).includes('content'), 'content is not a tab id: its page is gone')

// Every page that was in the old sidebar is still somewhere: a place or a Store row.
for (const id of ['home', 'orders', 'products', 'services', 'customers', 'reviews', 'logistics', 'tracking', 'brand', 'editor',
    'blog', 'domain', 'visit', 'reach', 'analytics', 'members', 'general', 'integrations', 'billing'])
    assert.ok(tab(id), `${id} is reachable`)

// The Store page's own pages (not links out): they get "‹ Store" and mark Store active.
assert.deepEqual([...STORE_TAB_IDS].sort(), ['analytics', 'blog', 'brand', 'customers', 'domain', 'editor', 'general', 'integrations',
    'logistics', 'members', 'reach', 'reviews', 'services', 'signups', 'tracking'])

// Every tab shown must be a known tab id, or routing to it 404s.
const KNOWN = new Set<string>(ALL_TAB_IDS)
for (const t of [...places, ...store.flatMap((s) => s.tabs)]) assert.ok(KNOWN.has(t.id), `tab "${t.id}" is in ALL_TAB_IDS`)

console.log('nav.test.ts OK')
