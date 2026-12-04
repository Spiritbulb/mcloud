// PalPluss can deliver the same callback more than once, and retries on any non-2xx. A top-up must
// be credited exactly once: claim the row first, credit only if the claim won, and hand the claim
// back if the credit fails so the retry can try again (found in the 2026-12-04 review).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { settleSuccessfulTopup, type TopupClaims } from './topup-settlement'

function fakeClaims() {
    let status = 'pending'
    const calls: string[] = []
    const claims: TopupClaims = {
        async claim() {
            calls.push('claim')
            if (status !== 'pending') return false
            status = 'success'
            return true
        },
        async release() {
            calls.push('release')
            status = 'pending'
        },
    }
    return { claims, calls, status: () => status }
}

test('credits once when the claim wins', async () => {
    const { claims } = fakeClaims()
    let credits = 0
    const r = await settleSuccessfulTopup(claims, async () => ++credits * 100)
    assert.deepEqual(r, { credited: true, balanceCents: 100 })
    assert.equal(credits, 1)
})

test('a duplicate delivery does not credit again', async () => {
    const { claims } = fakeClaims()
    let credits = 0
    const credit = async () => ++credits * 100
    const [a, b] = await Promise.all([settleSuccessfulTopup(claims, credit), settleSuccessfulTopup(claims, credit)])
    assert.equal(credits, 1)
    assert.equal([a, b].filter((r) => r.credited).length, 1)
})

test('a failed credit releases the claim and rethrows, so the retry can credit', async () => {
    const f = fakeClaims()
    await assert.rejects(
        settleSuccessfulTopup(f.claims, async () => {
            throw new Error('db down')
        }),
        /db down/,
    )
    assert.equal(f.status(), 'pending')
    let credits = 0
    const r = await settleSuccessfulTopup(f.claims, async () => ++credits * 100)
    assert.equal(r.credited, true)
    assert.equal(credits, 1)
})
