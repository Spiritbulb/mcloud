// The beta list is open to anyone, so both ways in (the /beta page's server action and the
// cross-origin /api/beta/join) must share one rate-limited path, and that limit must not eat
// into the login-code quota (found in the 2026-12-04 review).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { allowBetaSignup, allowMagicSend } from '../app/api/_auth-ratelimit'

test('beta signups are capped per email', () => {
    const email = 'cap@example.com'
    const results = Array.from({ length: 4 }, (_, i) => allowBetaSignup(email, `10.0.0.${i}`))
    assert.deepEqual(results, [true, true, true, false])
})

test('beta signups are capped per ip', () => {
    const results = Array.from({ length: 4 }, (_, i) => allowBetaSignup(`ip${i}@example.com`, '10.9.9.9'))
    assert.deepEqual(results, [true, true, true, false])
})

test('beta signups do not use up the login-code quota', () => {
    const email = 'both@example.com'
    for (let i = 0; i < 3; i++) allowBetaSignup(email, '10.1.1.1')
    assert.equal(allowMagicSend(email, '10.2.2.2'), true)
})

const read = (p: string) => readFileSync(path.join(import.meta.dirname, '..', p), 'utf8')

test('both entry points go through signUpForBeta', () => {
    for (const f of ['app/(marketing)/beta/actions.ts', 'app/api/beta/join/route.ts']) {
        const src = read(f)
        assert.match(src, /signUpForBeta\(/, `${f} must call signUpForBeta`)
        assert.doesNotMatch(src, /beta_signups/, `${f} must not write beta_signups itself`)
    }
})
