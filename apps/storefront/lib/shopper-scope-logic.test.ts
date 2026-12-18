import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { issuesGlobalSession, sessionScopeFor } from './shopper-scope-logic'

const domainStore = { id: 'store-a', slug: 'spiritb' }

test('the platform host gets the global session', () => {
    assert.deepEqual(sessionScopeFor({ isPlatform: true, domainStore: null, slug: 'spiritb' }), { storeId: null })
})

test("a store's own custom domain gets a session scoped to that store", () => {
    assert.deepEqual(sessionScopeFor({ isPlatform: false, domainStore, slug: 'spiritb' }), { storeId: 'store-a' })
})

test('a custom domain signing in for another store is refused', () => {
    assert.equal(sessionScopeFor({ isPlatform: false, domainStore, slug: 'other' }), null)
})

test('an unknown custom domain is refused', () => {
    assert.equal(sessionScopeFor({ isPlatform: false, domainStore: null, slug: 'spiritb' }), null)
})

const platform = 'https://app.mcloud.co.ke'

test('the global session goes only to the exact platform host or a real local-dev host', () => {
    for (const host of ['app.mcloud.co.ke', 'localhost:3001', 'localhost', '127.0.0.1:3001', '192.168.1.20:3001']) {
        assert.equal(issuesGlobalSession(host, platform), true, host)
    }
    for (const host of ['localhost.attacker.com', '127.0.0.1.evil.io', '192.168.1.5.evil.io', 'app.mcloud.co.ke.evil.io', 'shop.mcloud.co.ke', '']) {
        assert.equal(issuesGlobalSession(host, platform), false, host)
    }
})

test('the platform host check follows the configured origin, port included', () => {
    assert.equal(issuesGlobalSession('staging.mcloud.co.ke', 'https://staging.mcloud.co.ke'), true)
    assert.equal(issuesGlobalSession('app.mcloud.co.ke', 'https://staging.mcloud.co.ke'), false)
})

const api = path.join(import.meta.dirname, '..', 'app', 'api')
const read = (...p: string[]) => readFileSync(path.join(api, ...p), 'utf8')

test('code sign-in decides the scope before calling WorkOS and sets the sealed session only when global', () => {
    const src = read('store', '[slug]', 'auth', 'verify', 'route.ts')
    assert.match(src, /isPlatform = issuesGlobalSession\(host, platformOrigin\(\)\)/)
    assert.doesNotMatch(src, /isPlatformHost/)
    const scope = src.indexOf('sessionScopeFor(')
    assert.ok(scope !== -1 && scope < src.indexOf('verifyShopperCode('), 'scope must be decided before WorkOS')
    assert.match(src, /scope\.storeId === null\s*\?\s*result\.sealedSession\s*:\s*scopedSessionToken\(/)
})

test('the ticket route and the handoff never carry the sealed session', () => {
    const ticket = read('shopper', 'ticket', 'route.ts')
    assert.doesNotMatch(ticket, /sealedSession/)
    assert.match(ticket, /scopedSessionToken\(/)
    const callback = read('shopper', 'callback', 'route.ts')
    assert.ok(callback.indexOf('issuesGlobalSession(host, origin)') < callback.indexOf('setShopperCookie('), 'callback must check its host first')
    assert.doesNotMatch(callback, /createTicket\([^)]*sealedSession/)
    const lib = readFileSync(path.join(import.meta.dirname, 'shopper-ticket.ts'), 'utf8')
    assert.doesNotMatch(lib, /sealed/i)
})
