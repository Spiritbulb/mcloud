import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalizeShopperEmail, readState, sessionOutcome, shopperCookieOptions, signState } from './shopper-logic'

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

test('sessionOutcome', () => {
    assert.equal(sessionOutcome({ authenticated: true }), 'ok')
    assert.equal(sessionOutcome({ authenticated: false, reason: 'invalid_jwt' }), 'refresh')
    assert.equal(sessionOutcome({ authenticated: false, reason: 'no_session_cookie_provided' }), 'signed-out')
})
