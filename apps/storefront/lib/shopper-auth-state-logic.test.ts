import { test } from 'node:test'
import assert from 'node:assert/strict'
import { authStateFromMe, shouldAskMe } from './shopper-auth-state-logic'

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

test('a visitor with no hint asks once per tab, then never', () => {
    assert.equal(shouldAskMe(false, false), true)
    assert.equal(shouldAskMe(false, true), false)
})

test('a hinted visitor always asks', () => {
    assert.equal(shouldAskMe(true, true), true)
    assert.equal(shouldAskMe(true, false), true)
})

test('the browser reads the hint from the Node-free module', async () => {
    const { readFileSync } = await import('node:fs')
    const path = await import('node:path')
    const ctx = readFileSync(path.join(import.meta.dirname, '..', 'contexts', 'CustomerAuthContext.tsx'), 'utf8')
    assert.match(ctx, /from '@mcloud\/auth\/shopper-hint'/)
    assert.doesNotMatch(ctx, /@mcloud\/auth\/shopper(-logic)?'/) // node:crypto / next/headers
    const hint = readFileSync(path.join(import.meta.dirname, '..', '..', '..', 'packages', 'auth', 'src', 'shopper-hint.ts'), 'utf8')
    assert.doesNotMatch(hint, /^import /m)
})
