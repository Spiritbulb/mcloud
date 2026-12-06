// The mobile apps send `Authorization: Bearer <token>`. getMobileSession reads it through
// bearerToken(), shared by ./server and ./standalone since the adapter layer was removed.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bearerToken } from './bearer'

test('reads the token from a Bearer header, any case, trimmed', () => {
    assert.equal(bearerToken('Bearer abc.def'), 'abc.def')
    assert.equal(bearerToken('bearer   abc '), 'abc')
})

test('anything else is no token', () => {
    assert.equal(bearerToken(null), null)
    assert.equal(bearerToken(''), null)
    assert.equal(bearerToken('Basic abc'), null)
    assert.equal(bearerToken('Bearer '), null)
})
