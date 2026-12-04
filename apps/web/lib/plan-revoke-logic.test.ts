// Revoking a store's plan cancels its active subscriptions, wallet-paid ones included, with no
// refund (owner's decision, 2026-12-04). The audit entry must say what was cancelled and that no
// refund was made, so the money question can be answered later.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describeRevoke } from './plan-revoke-logic'

test('names the paid subscriptions cancelled and says there was no refund', () => {
    const s = describeRevoke('pro', [
        { id: 's1', provider: 'wallet', amount: 1500, currency: 'KES', plan: 'pro' },
        { id: 's2', provider: 'admin', amount: 0, currency: 'KES', plan: 'pro' },
    ])
    assert.equal(s, 'Revoked paid plan (was pro); cancelled 2 subscription(s), KES 1,500 paid, not refunded')
})

test('a revoke with nothing active says so', () => {
    assert.equal(describeRevoke('free', []), 'Revoked paid plan (was free); no active subscription')
})

test('the revoke route records the cancelled rows', () => {
    const src = readFileSync(path.join(import.meta.dirname, '..', 'app/api/admin/stores/[id]/plan/route.ts'), 'utf8')
    assert.match(src, /\.update\(\{ status: 'cancelled' \}\)[\s\S]*?\.select\(/, 'the cancel must return the rows it cancelled')
    assert.match(src, /describeRevoke\(/)
    assert.match(src, /cancelledSubscriptions/)
})
