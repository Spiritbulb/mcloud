import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
    SCOPED_SESSION_TTL_MS,
    isShopperBindHash,
    normalizeShopperEmail,
    readScopedSession,
    readState,
    sessionOutcome,
    shopperCookieOptions,
    signScopedSession,
    signState,
} from './shopper-logic'

test('cookie options: host-only, secure except on localhost', () => {
    const local = shopperCookieOptions('localhost:3001')
    const prod = shopperCookieOptions('app.mcloud.co.ke')
    assert.equal(local.secure, false)
    assert.equal(shopperCookieOptions('127.0.0.1:3001').secure, false)
    assert.equal(prod.secure, true)
    assert.ok(!('domain' in local))
    assert.ok(!('domain' in prod))
    assert.equal(prod.maxAge, 60 * 60 * 24 * 30)
    assert.equal(prod.httpOnly, true)
    assert.equal(prod.sameSite, 'lax')
    assert.equal(prod.path, '/')
})

test('normalizeShopperEmail', () => {
    assert.equal(normalizeShopperEmail('  Jane@Example.COM '), 'jane@example.com')
    for (const bad of ['', 'jane', 'a@b', 42, null, 'a@@b.co', `${'a'.repeat(250)}@b.co`]) {
        assert.equal(normalizeShopperEmail(bad), null, String(bad))
    }
})

test('state round-trips and rejects tampering', () => {
    const p = { returnTo: 'https://shop.example/checkout?x=1', nonce: 'abc', exp: 1_000_000 }
    const state = signState(p, 's')
    assert.deepEqual(readState(state, 's', p.exp - 1), { returnTo: p.returnTo, nonce: 'abc' })
    assert.equal(readState(state, 't', p.exp - 1), null)
    assert.equal(readState(state, 's', p.exp + 1), null)
    const [payload, sig] = state.split('.')
    const flipped = (payload[0] === 'A' ? 'B' : 'A') + payload.slice(1)
    assert.equal(readState(`${flipped}.${sig}`, 's', p.exp - 1), null)
    assert.equal(readState('garbage', 's', p.exp - 1), null)
})

test('state carries a browser-binding hash when given one, and only a well-formed one', () => {
    const bind = 'a'.repeat(64)
    const p = { returnTo: 'https://shop.example/checkout', nonce: 'abc', exp: 1_000_000 }
    assert.deepEqual(readState(signState({ ...p, bind }, 's'), 's', p.exp - 1), { returnTo: p.returnTo, nonce: 'abc', bind })
    assert.equal(readState(signState({ ...p, bind: 'nothex' }, 's'), 's', p.exp - 1), null)
    assert.equal(isShopperBindHash(bind), true)
    assert.equal(isShopperBindHash('A'.repeat(64)), false)
    assert.equal(isShopperBindHash('a'.repeat(63)), false)
    assert.equal(isShopperBindHash(null), false)
})

test('sessionOutcome', () => {
    assert.equal(sessionOutcome({ authenticated: true }), 'ok')
    assert.equal(sessionOutcome({ authenticated: false, reason: 'invalid_jwt' }), 'refresh')
    assert.equal(sessionOutcome({ authenticated: false, reason: 'no_session_cookie_provided' }), 'signed-out')
})

const scoped = { userId: 'user_1', email: 'jane@x.co', storeId: 'store-a', exp: 2_000_000 }

test('scoped session round-trips', () => {
    const token = signScopedSession(scoped, 's')
    assert.ok(token.startsWith('s1.'))
    assert.deepEqual(readScopedSession(token, 's', scoped.exp - 1), { userId: 'user_1', email: 'jane@x.co', storeId: 'store-a' })
    assert.equal(SCOPED_SESSION_TTL_MS, 30 * 24 * 60 * 60 * 1000)
})

test('scoped session rejects a wrong secret, expiry and tampering', () => {
    const token = signScopedSession(scoped, 's')
    assert.equal(readScopedSession(token, 't', scoped.exp - 1), null)
    assert.equal(readScopedSession(token, 's', scoped.exp), null)
    const [payload, sig] = token.slice(3).split('.')
    const other = Buffer.from(JSON.stringify({ ...scoped, storeId: 'store-b' })).toString('base64url')
    assert.equal(readScopedSession(`s1.${other}.${sig}`, 's', scoped.exp - 1), null)
    assert.equal(readScopedSession(`${payload}.${sig}`, 's', scoped.exp - 1), null)
    assert.equal(readScopedSession('s1.garbage', 's', scoped.exp - 1), null)
})

test('a state never verifies as a scoped session, nor a scoped session as a state', () => {
    const state = signState({ returnTo: 'https://x.co/', nonce: 'n', exp: scoped.exp }, 's')
    assert.equal(readScopedSession(`s1.${state}`, 's', scoped.exp - 1), null)
    const token = signScopedSession(scoped, 's')
    assert.equal(readState(token.slice(3), 's', scoped.exp - 1), null)
    assert.equal(readState(token, 's', scoped.exp - 1), null)
})
