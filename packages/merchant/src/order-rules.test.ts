import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CONFIRM_MAX_AGE_MS,
  CONFIRM_MIN_AGE_MS,
  isCompletedDonation,
  isDonation,
  isSale,
  isToConfirm,
  isToFulfil,
  isUnderpaid,
  type OrderFacts,
} from './order-rules.ts'

const NOW = Date.parse('2026-11-27T12:00:00Z')
const ago = (ms: number) => new Date(NOW - ms).toISOString()
const H = 3_600_000

function order(over: Partial<OrderFacts> = {}): OrderFacts {
  return {
    status: 'pending',
    fulfillment_status: null,
    is_donation: null,
    payment_status: null,
    created_at: ago(2 * H),
    ...over,
  }
}

test('constants', () => {
  assert.equal(CONFIRM_MIN_AGE_MS, H)
  assert.equal(CONFIRM_MAX_AGE_MS, 48 * H)
})

test('isDonation', () => {
  assert.equal(isDonation({ is_donation: 'true' }), true)
  assert.equal(isDonation({ is_donation: true }), true)
  assert.equal(isDonation({ is_donation: null }), false)
  assert.equal(isDonation({ is_donation: 'false' }), false)
  assert.equal(isDonation({ is_donation: false }), false)
})

test('isCompletedDonation', () => {
  assert.equal(isCompletedDonation({ is_donation: 'true', payment_status: 'completed' }), true)
  assert.equal(isCompletedDonation({ is_donation: 'true', payment_status: 'pending' }), false)
  assert.equal(isCompletedDonation({ is_donation: null, payment_status: 'completed' }), false)
})

test('isSale', () => {
  assert.equal(isSale({ status: 'paid', is_donation: null }), true)
  assert.equal(isSale({ status: 'paid', is_donation: 'true' }), false)
  for (const status of ['pending', 'refunded', 'cancelled']) {
    assert.equal(isSale({ status, is_donation: null }), false)
  }
})

test('isToFulfil', () => {
  const f = (fulfillment_status: string | null, status = 'paid', is_donation: string | null = null) =>
    isToFulfil({ status, fulfillment_status, is_donation })
  assert.equal(f('unfulfilled'), true)
  assert.equal(f('partially_fulfilled'), true)
  assert.equal(f(null), true)
  assert.equal(f('fulfilled'), false)
  assert.equal(f('unfulfilled', 'pending'), false)
  assert.equal(f('unfulfilled', 'paid', 'true'), false)
})

test('isUnderpaid', () => {
  assert.equal(isUnderpaid({ status: 'pending', payment_status: 'underpaid', is_donation: null }), true)
  assert.equal(isUnderpaid({ status: 'pending', payment_status: 'underpaid', is_donation: 'true' }), false)
  assert.equal(isUnderpaid({ status: 'paid', payment_status: 'underpaid', is_donation: null }), false)
})

test('isToConfirm: allowed payment states at 2 h', () => {
  for (const payment_status of ['pending', 'submitted', 'failed', null]) {
    assert.equal(isToConfirm(order({ payment_status }), NOW), true, String(payment_status))
  }
})

test('isToConfirm: age window is inclusive at 1 h and 48 h', () => {
  assert.equal(isToConfirm(order({ created_at: ago(59 * 60_000) }), NOW), false)
  assert.equal(isToConfirm(order({ created_at: ago(H) }), NOW), true)
  assert.equal(isToConfirm(order({ created_at: ago(48 * H) }), NOW), true)
  assert.equal(isToConfirm(order({ created_at: ago(48 * H + 60_000) }), NOW), false)
})

test('isToConfirm: excluded cases', () => {
  assert.equal(isToConfirm(order({ payment_status: 'underpaid' }), NOW), false)
  assert.equal(isToConfirm(order({ payment_status: 'completed' }), NOW), false)
  assert.equal(isToConfirm(order({ is_donation: 'true' }), NOW), false)
  assert.equal(isToConfirm(order({ status: 'paid' }), NOW), false)
  assert.equal(isToConfirm(order({ created_at: null }), NOW), false)
})
