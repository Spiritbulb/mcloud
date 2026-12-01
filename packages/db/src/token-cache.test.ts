import assert from 'node:assert/strict'
import { createTokenCache, peekJwt } from './token-cache'

const jwt = (payload: object) =>
    `${Buffer.from('{"alg":"ES256"}').toString('base64url')}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.sig`

const now = 1_800_000_000_000
const inAnHour = now / 1000 + 3600

// peekJwt reads the payload without verifying it
assert.deepEqual(peekJwt(jwt({ iss: 'x', exp: 1 })), { iss: 'x', exp: 1 })
assert.equal(peekJwt('not-a-jwt'), null)
assert.equal(peekJwt('a.%%%.c'), null)

// a cached token is returned until the TTL ends
{
    const cache = createTokenCache<string>(60_000)
    const t = jwt({ exp: inAnHour })
    cache.set(t, 'alice', now)
    assert.equal(cache.get(t, now + 59_000), 'alice')
    assert.equal(cache.get(t, now + 60_000), undefined)
    assert.equal(cache.get(jwt({ exp: inAnHour, other: 1 }), now), undefined)
}

// an entry never outlives the token's own exp
{
    const cache = createTokenCache<string>(60_000)
    const t = jwt({ exp: now / 1000 + 10 })
    cache.set(t, 'bob', now)
    assert.equal(cache.get(t, now + 9_000), 'bob')
    assert.equal(cache.get(t, now + 10_000), undefined)
}

// an already-expired token is not stored
{
    const cache = createTokenCache<string>(60_000)
    cache.set(jwt({ exp: now / 1000 - 1 }), 'old', now)
    assert.equal(cache.size, 0)
}

console.log('token-cache tests passed')
