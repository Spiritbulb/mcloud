// M-Pesa PIN prompts go to whatever number the caller types. Without a limit anyone could flood
// a phone with prompts and drag down the PalPluss success ratio the platform account depends on.
// Owner's choice (2026-12-04): 3 prompts per 10 minutes, per person and per phone.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { allowStkPrompt } from './stk-ratelimit'

const T0 = 1_000_000

test('three prompts per person in ten minutes, then refused', () => {
    const r = [0, 1, 2, 3].map((i) => allowStkPrompt('user-a', `25470000000${i}`, T0 + i))
    assert.deepEqual(r, [true, true, true, false])
})

test('three prompts per phone in ten minutes, whoever asks', () => {
    const r = [0, 1, 2, 3].map((i) => allowStkPrompt(`user-p${i}`, '254711111111', T0 + i))
    assert.deepEqual(r, [true, true, true, false])
})

test('the window resets after ten minutes', () => {
    for (let i = 0; i < 3; i++) allowStkPrompt('user-w', '254722222222', T0)
    assert.equal(allowStkPrompt('user-w', '254722222222', T0 + 1), false)
    assert.equal(allowStkPrompt('user-w', '254722222222', T0 + 10 * 60_000 + 1), true)
})

test('phone formats count as the same number', () => {
    for (let i = 0; i < 3; i++) allowStkPrompt(`user-f${i}`, '0733333333', T0)
    assert.equal(allowStkPrompt('user-f9', '254733333333', T0), false)
    assert.equal(allowStkPrompt('user-f8', '+254 733 333 333', T0), false)
})

for (const f of ['app/api/org/[orgSlug]/wallet/topup/route.ts', 'lib/reach/checkout.ts']) {
    test(`${f} checks the prompt limit before sending a prompt`, () => {
        const src = readFileSync(path.join(import.meta.dirname, '..', f), 'utf8')
        const check = src.indexOf('allowStkPrompt(')
        assert.ok(check !== -1 && check < src.indexOf('initiateStkPush('), 'allowStkPrompt must come first')
    })
}
