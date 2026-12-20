// Which orders a platform admin may cancel or delete. Delete is only for orders that never saw any
// money or a payment code, so a real payment can never vanish from the books.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canCancel, canDelete, cancelReason, moneyRecorded } from './admin-order-logic'

test('canCancel: open orders yes, cancelled or refunded no', () => {
    assert.equal(canCancel({ status: 'pending', metadata: {} }), true)
    assert.equal(canCancel({ status: 'paid', metadata: {} }), true)
    assert.equal(canCancel({ status: 'cancelled', metadata: {} }), false)
    assert.equal(canCancel({ status: 'refunded', metadata: {} }), false)
})

test('canDelete: only unpaid orders with no trace of payment', () => {
    assert.equal(canDelete({ status: 'pending', metadata: {} }), true)
    assert.equal(canDelete({ status: 'cancelled', metadata: null }), true)
    assert.equal(canDelete({ status: 'paid', metadata: {} }), false)
    assert.equal(canDelete({ status: 'refunded', metadata: {} }), false)
    for (const key of ['mpesa_transaction_code', 'mpesa_rejected_codes', 'mpesa_amount_paid', 'paypal_captured_amount']) {
        assert.equal(canDelete({ status: 'pending', metadata: { [key]: 'x' } }), false, key)
    }
    for (const ps of ['paid', 'underpaid', 'completed']) {
        assert.equal(canDelete({ status: 'pending', metadata: { payment_status: ps } }), false, ps)
    }
    assert.equal(canDelete({ status: 'pending', metadata: { payment_status: 'failed' } }), true, 'a failed push moved no money')
})

test('cancelReason trims and bounds the reason', () => {
    assert.equal(cancelReason('  test order '), 'test order')
    assert.equal(cancelReason('ok'), null)
    assert.equal(cancelReason('x'.repeat(201)), null)
    assert.equal(cancelReason('x'.repeat(200)), 'x'.repeat(200))
    assert.equal(cancelReason(42), null)
})

test('canDelete: an order that was ever paid stays, even after a cancel', () => {
    assert.equal(canDelete({ status: 'cancelled', metadata: { cancelled_from: 'paid' } }), false)
    assert.equal(canDelete({ status: 'cancelled', metadata: { cancelled_from: 'refunded' } }), false)
    assert.equal(canDelete({ status: 'cancelled', metadata: { cancelled_from: 'pending' } }), true)
    assert.equal(canDelete({ status: 'cancelled', metadata: { paid_confirmed_by: 'merchant' } }), false)
    assert.equal(canDelete({ status: 'pending', metadata: { paid_confirmed_by: 'merchant' } }), false, 'paid then set back to pending')
})

test('moneyRecorded: paid, or any amount that came in', () => {
    assert.equal(moneyRecorded({ status: 'paid', metadata: {} }), true)
    assert.equal(moneyRecorded({ status: 'pending', metadata: { payment_status: 'underpaid', mpesa_amount_paid: 500 } }), true)
    assert.equal(moneyRecorded({ status: 'pending', metadata: { paypal_captured_amount: '10.00' } }), true)
    assert.equal(moneyRecorded({ status: 'pending', metadata: { payment_status: 'submitted', mpesa_transaction_code: 'QK1' } }), false)
    assert.equal(moneyRecorded({ status: 'pending', metadata: {} }), false)
})
