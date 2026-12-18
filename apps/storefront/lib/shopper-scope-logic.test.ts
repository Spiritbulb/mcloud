import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { sessionScopeFor } from './shopper-scope-logic'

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

const api = path.join(import.meta.dirname, '..', 'app', 'api')
const read = (...p: string[]) => readFileSync(path.join(api, ...p), 'utf8')

test('code sign-in decides the scope before calling WorkOS and sets the sealed session only when global', () => {
    const src = read('store', '[slug]', 'auth', 'verify', 'route.ts')
    const scope = src.indexOf('sessionScopeFor(')
    assert.ok(scope !== -1 && scope < src.indexOf('verifyShopperCode('), 'scope must be decided before WorkOS')
    assert.match(src, /scope\.storeId === null\s*\?\s*result\.sealedSession\s*:\s*scopedSessionToken\(/)
})

test('the ticket route and the handoff never carry the sealed session', () => {
    const ticket = read('shopper', 'ticket', 'route.ts')
    assert.doesNotMatch(ticket, /sealedSession/)
    assert.match(ticket, /scopedSessionToken\(/)
    const callback = read('shopper', 'callback', 'route.ts')
    assert.doesNotMatch(callback, /createTicket\([^)]*sealedSession/)
    const lib = readFileSync(path.join(import.meta.dirname, 'shopper-ticket.ts'), 'utf8')
    assert.doesNotMatch(lib, /sealed/i)
})
