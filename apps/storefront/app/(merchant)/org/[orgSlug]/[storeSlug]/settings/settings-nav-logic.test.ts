import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sectionsFor } from '@mcloud/verticals'
import { activeNavId, findNavItem } from '@mcloud/ui/kit/nav-logic'
import { BARE_TABS, UNLISTED_LABELS, settingsPath, settingsSections, tabFromPath } from './settings-nav-logic.ts'

const shop = sectionsFor()
const OUT = { storefront: 'https://reach.example/store/s', billing: 'https://web.example/org/a/billing' }

test('settingsPath: the overview is the settings root, every other tab a sub-path', () => {
    assert.equal(settingsPath('acme', 'reach'), '/org/acme/reach/settings')
    assert.equal(settingsPath('acme', 'reach', 'home'), '/org/acme/reach/settings')
    assert.equal(settingsPath('acme', 'reach', 'orders'), '/org/acme/reach/settings/orders')
})

test('tabFromPath reads the first segment after /settings/', () => {
    assert.equal(tabFromPath('/org/acme/reach/settings'), 'home')
    assert.equal(tabFromPath('/org/acme/reach/settings/'), 'home')
    assert.equal(tabFromPath('/org/acme/reach/settings/orders'), 'orders')
    assert.equal(tabFromPath('/org/acme/reach/settings/integrations/payments'), 'integrations')
    assert.equal(tabFromPath('/org/acme/reach/settings/orders?status=paid'), 'orders')
})

test('every shop tab becomes a link under the store, and the URL finds it again', () => {
    const sections = settingsSections(shop, 'acme', 'reach', 'pro', OUT)
    const items = sections.flatMap((s) => s.items).filter((i) => !i.external)
    assert.equal(items.length, shop.flatMap((s) => s.tabs).filter((t) => !t.external).length)
    for (const item of items) {
        assert.ok(item.href.startsWith('/org/acme/reach/settings'), item.href)
        assert.equal(findNavItem(sections, tabFromPath(item.href))?.id, item.id)
        assert.equal(activeNavId(sections, item.href), item.id)
    }
})

test('a tab with sub-tabs links to its first one, and still reads as that tab', () => {
    const sections = settingsSections(shop, 'acme', 'reach', 'pro', OUT)
    const integrations = findNavItem(sections, 'integrations')
    assert.equal(integrations?.href, '/org/acme/reach/settings/integrations/payments')
    assert.equal(tabFromPath('/org/acme/reach/settings/integrations/social'), 'integrations')
})

test('plan badges name the plan that unlocks the tab, and only to stores below it', () => {
    const items = (plan: 'free' | 'hobby' | 'pro', groups = shop) =>
        settingsSections(groups, 'a', 's', plan, OUT).flatMap((s) => s.items)
    const badge = (list: ReturnType<typeof items>, id: string) => list.find((i) => i.id === id)?.badge
    // Gated at Hobby (PLAN_LIMITS.hobby): custom domain, team seats, customer accounts, blog.
    for (const id of ['domain', 'members', 'customers', 'blog']) {
        assert.equal(badge(items('free'), id), 'Hobby', id)
        assert.equal(badge(items('hobby'), id), undefined, id)
        assert.equal(badge(items('pro'), id), undefined, id)
    }
    // Mostly free inside (PayPal, payments); the gated parts say so on the page.
    assert.equal(badge(items('free'), 'integrations'), undefined)
    assert.equal(badge(items('free'), 'analytics'), undefined)
    // Not plan-gated: Beta only.
    assert.equal(badge(items('free'), 'logistics'), 'Beta')
    assert.equal(badge(items('pro'), 'tracking'), 'Beta')
    assert.equal(badge(items('free'), 'orders'), undefined)
})

test('unlisted and full-bleed routes are not nav items', () => {
    const sections = settingsSections(shop, 'a', 's', 'pro', OUT)
    for (const tab of Object.keys(UNLISTED_LABELS)) assert.equal(findNavItem(sections, tab), undefined, tab)
    assert.ok(BARE_TABS.has('editor'))
    assert.ok(findNavItem(sections, 'editor'), 'the editor is in the nav')
})

test('links out: Visit storefront and Billing go where the shell says, never badged', () => {
    const items = settingsSections(shop, 'a', 's', 'free', OUT).flatMap((s) => s.items)
    const visit = items.find((i) => i.id === 'visit')
    const billing = items.find((i) => i.id === 'billing')
    assert.deepEqual([visit?.href, visit?.external, visit?.badge], [OUT.storefront, true, undefined])
    assert.deepEqual([billing?.href, billing?.external, billing?.badge], [OUT.billing, true, undefined])
    assert.equal(items.filter((i) => i.external).length, 2)
})

test('a partner mark reaches the shell with its dark-theme version', () => {
    const reach = findNavItem(settingsSections(shop, 'a', 's', 'pro', OUT), 'reach')
    assert.deepEqual([reach?.image, reach?.imageDark], ['/brand/reach-mark-light.svg', '/brand/reach-mark-dark.svg'])
})

test('unlabelled top and bottom groups stay unlabelled', () => {
    const sections = settingsSections(shop, 'a', 's', 'pro', OUT)
    assert.equal(sections[0].label, undefined)
    assert.equal(sections.at(-1)?.label, undefined)
})
