import { test } from 'node:test'
import assert from 'node:assert/strict'
import { windowCharge, type BillingRow } from './server-charge-logic.ts'

const NOW = Date.parse('2026-12-22T12:00:00Z')
const row = (minutesAgo: number, rate = 600): BillingRow => ({
  server_id: 's', org_id: 'o', hourly_rate_cents: rate, last_billed_at: new Date(NOW - minutesAgo * 60_000).toISOString(),
})

test('charges the elapsed hours at the hourly rate, rounded to the cent', () => {
  assert.deepEqual(windowCharge(row(10), NOW), { chargeCents: 100, elapsedHours: 10 / 60 })
  assert.equal(windowCharge(row(60, 333), NOW)?.chargeCents, 333)
})

test('waits while less than a minute has passed, and never charges a non-positive amount', () => {
  assert.equal(windowCharge(row(0.5), NOW), null)
  assert.equal(windowCharge(row(-5), NOW), null)
  assert.equal(windowCharge(row(10, 0), NOW), null)
})

test('an unreadable last_billed_at is skipped, not charged from the epoch', () => {
  assert.equal(windowCharge({ ...row(10), last_billed_at: 'nope' }, NOW), null)
})
