import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatKes, formatWalletHours, serverBillingSummary, timeAgo } from './server-billing-logic.ts'
import { hourlyRateCentsForMonthlyKes } from './wallet-math.ts'

const row = { hourly_rate_cents: 1370, last_billed_at: '2026-11-28T08:00:00Z', suspended_at: null }

test('summary turns the stored rate into hourly and monthly KES', () => {
  const s = serverBillingSummary(row, 50_000)
  assert.equal(s.hourlyKes, 13.7)
  assert.equal(s.monthlyKes, 10_001)
  assert.equal(s.suspended, false)
  assert.equal(s.since, row.last_billed_at)
})

test('the monthly figure round-trips the rate the create form charges', () => {
  const rate = hourlyRateCentsForMonthlyKes(10_000)
  const s = serverBillingSummary({ ...row, hourly_rate_cents: rate }, 0)
  // Rounding up to whole cents costs at most 730 cents a month.
  assert.ok(s.monthlyKes >= 10_000 && s.monthlyKes < 10_000 + 7.31, String(s.monthlyKes))
})

test('a suspended server reports when charging stopped', () => {
  const s = serverBillingSummary({ ...row, suspended_at: '2026-11-27T10:00:00Z' }, 0)
  assert.equal(s.suspended, true)
  assert.equal(s.since, '2026-11-27T10:00:00Z')
})

test('wallet hours are whole hours at this rate, never negative', () => {
  assert.equal(serverBillingSummary(row, 13_700).walletHours, 10)
  assert.equal(serverBillingSummary(row, 13_699).walletHours, 9)
  assert.equal(serverBillingSummary(row, -500).walletHours, 0)
  assert.equal(serverBillingSummary({ ...row, hourly_rate_cents: 0 }, 500).walletHours, null)
})

test('formatting', () => {
  assert.equal(formatKes(13.7), 'KSh 13.70')
  assert.equal(formatKes(10001), 'KSh 10,001.00')
  assert.equal(formatWalletHours(0), 'less than an hour')
  assert.equal(formatWalletHours(1), '1 hour')
  assert.equal(formatWalletHours(47), '47 hours')
  assert.equal(formatWalletHours(73), 'about 3 days')
})

test('timeAgo', () => {
  const now = Date.parse('2026-11-28T10:00:00Z')
  assert.equal(timeAgo('2026-11-28T09:59:40Z', now), 'just now')
  assert.equal(timeAgo('2026-11-28T09:59:00Z', now), '1 minute ago')
  assert.equal(timeAgo('2026-11-28T09:48:00Z', now), '12 minutes ago')
  assert.equal(timeAgo('2026-11-28T07:00:00Z', now), '3 hours ago')
  assert.equal(timeAgo('2026-11-25T10:00:00Z', now), '3 days ago')
  assert.equal(timeAgo('2026-11-28T10:05:00Z', now), 'just now')
  assert.equal(timeAgo('not a date', now), 'unknown')
})
