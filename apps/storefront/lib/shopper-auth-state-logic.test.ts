import { test } from 'node:test'
import assert from 'node:assert/strict'
import { authStateFromMe } from './shopper-auth-state-logic'

test('no answer from me means signed out', () => {
    assert.deepEqual(authStateFromMe(null), { user: null, pendingTerms: null })
})

test('a shopper who has accepted the terms is signed in', () => {
    assert.deepEqual(authStateFromMe({ email: 'a@b.co', needsTerms: false }), { user: { email: 'a@b.co' }, pendingTerms: null })
})

test('a shopper who has not accepted is not signed in yet and must see the terms step', () => {
    assert.deepEqual(authStateFromMe({ email: 'a@b.co', needsTerms: true }), { user: null, pendingTerms: { email: 'a@b.co' } })
})

test('needsTerms without a session is signed out', () => {
    assert.deepEqual(authStateFromMe({ email: null, needsTerms: true }), { user: null, pendingTerms: null })
})
