import { test } from 'node:test'
import assert from 'node:assert/strict'
import { storeSectionsFor } from '@mcloud/verticals'
import { settingsSections } from '../settings-nav-logic.ts'
import { storeRows } from './store-page-logic.ts'

const OUT = { storefront: 'https://s.example', billing: 'https://web.example/org/a/billing' }
const sections = (plan: 'free' | 'hobby' | 'pro') => settingsSections(storeSectionsFor(), 'a', 's', plan, OUT)

test('the Store page keeps every section and row of the nav model, in order', () => {
    const page = storeRows(sections('pro'), { domain: null, plan: 'pro' })
    assert.deepEqual(page.map((s) => s.caption), ['Selling on Reach', 'Your storefront', 'Selling', 'Team and numbers', 'Settings', 'Plan and billing'])
    assert.deepEqual(page.flatMap((s) => s.rows.map((r) => r.id)), sections('pro').flatMap((s) => s.items.map((i) => i.id)))
})

test('every row says what it is: a value where the store row has one, else a subtitle', () => {
    for (const row of storeRows(sections('free'), { domain: null, plan: 'free' }).flatMap((s) => s.rows))
        assert.ok(row.value || row.subtitle, row.id)
})

test('values: the custom domain or Not set, and the plan by name', () => {
    const rows = (domain: string | null, plan: 'free' | 'hobby' | 'pro') => storeRows(sections(plan), { domain, plan }).flatMap((s) => s.rows)
    const value = (list: ReturnType<typeof rows>, id: string) => list.find((r) => r.id === id)?.value
    assert.equal(value(rows(null, 'free'), 'domain'), 'Not set')
    assert.equal(value(rows('candy.co.ke', 'hobby'), 'domain'), 'candy.co.ke')
    assert.equal(value(rows(null, 'free'), 'billing'), 'Free')
    assert.equal(value(rows(null, 'pro'), 'billing'), 'Pro')
})

test('badges and links out carry over', () => {
    const list = storeRows(sections('free'), { domain: null, plan: 'free' }).flatMap((s) => s.rows)
    const row = (id: string) => list.find((r) => r.id === id)!
    assert.equal(row('domain').badge, 'Hobby')
    assert.equal(row('logistics').badge, 'Beta')
    assert.deepEqual([row('visit').href, row('visit').external], [OUT.storefront, true])
    assert.equal(row('integrations').subtitle, 'Payments, notifications and socials')
})
