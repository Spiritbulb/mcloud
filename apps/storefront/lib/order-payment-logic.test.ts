// Store-owner payment steps on a manual M-Pesa order: confirm, reject the code, and when to ask
// "did the customer pay on delivery?". Pure rules; the actions live in lib/admin/order-actions.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { codeRejected, confirmPaymentPatch, markPaidPatch, needsPaymentPrompt, rejectCodePatch, shopperCode } from './order-payment-logic'
import { orderIsPayable } from '@mcloud/merchant/payments'

const NOW = '2026-12-16T12:00:00.000Z'

test('confirmPaymentPatch keeps other keys and records the code', () => {
    const out = confirmPaymentPatch({ a: 1, mpesa_transaction_code: 'QK1' }, 'user-1', NOW)
    assert.equal(out.a, 1)
    assert.equal(out.mpesa_transaction_code, 'QK1')
    assert.equal(out.payment_status, 'completed')
    assert.equal(out.paid_confirmed_by, 'merchant')
    assert.equal(out.paid_confirmed_by_user, 'user-1')
    assert.equal(out.paid_confirmed_at, NOW)
    assert.equal(out.paid_confirmed_code, 'QK1')
})

test('confirmPaymentPatch without a code has no paid_confirmed_code', () => {
    const out = confirmPaymentPatch({}, 'user-1', NOW)
    assert.equal('paid_confirmed_code' in out, false)
    assert.equal(out.paid_confirmed_by, 'merchant')
})

test('rejectCodePatch returns null without a code', () => {
    assert.equal(rejectCodePatch({ payment_status: 'submitted' }), null)
})

test('rejectCodePatch moves the code to mpesa_rejected_codes', () => {
    const out = rejectCodePatch({ payment_status: 'submitted', mpesa_transaction_code: 'QK2', mpesa_rejected_codes: ['QK1'], mpesa_code_submissions: 2 })
    assert.ok(out)
    assert.equal('mpesa_transaction_code' in out, false)
    assert.deepEqual(out.mpesa_rejected_codes, ['QK1', 'QK2'])
    assert.equal(out.payment_status, 'code_rejected')
    assert.equal(out.mpesa_code_submissions, 2)
})

test('rejectCodePatch ignores a malformed rejected list', () => {
    const out = rejectCodePatch({ payment_status: 'submitted', mpesa_transaction_code: 'QK2', mpesa_rejected_codes: 'junk' })
    assert.deepEqual(out?.mpesa_rejected_codes, ['QK2'])
})

test('needsPaymentPrompt only for delivering a pending order', () => {
    assert.equal(needsPaymentPrompt({ status: 'pending' }, { field: 'fulfillment_status', value: 'fulfilled' }), true)
    assert.equal(needsPaymentPrompt({ status: 'pending' }, { field: 'fulfillment_status', value: 'partially_fulfilled' }), true)
    assert.equal(needsPaymentPrompt({ status: 'paid' }, { field: 'fulfillment_status', value: 'fulfilled' }), false)
    assert.equal(needsPaymentPrompt({ status: 'pending' }, { field: 'fulfillment_status', value: 'unfulfilled' }), false)
    assert.equal(needsPaymentPrompt({ status: 'pending' }, { field: 'status', value: 'paid' }), false)
})

test('codeRejected reads payment_status', () => {
    assert.equal(codeRejected({ payment_status: 'code_rejected' }), true)
    assert.equal(codeRejected({ payment_status: 'submitted' }), false)
    assert.equal(codeRejected(null), false)
})

test('a Safaricom receipt on an underpaid STK order is not the shopper\'s code', () => {
    const underpaid = { payment_status: 'underpaid', mpesa_transaction_code: 'SAF123', mpesa_amount_paid: 500 }
    assert.equal(rejectCodePatch(underpaid), null)
    assert.equal(shopperCode({ payment_status: 'underpaid', mpesa_code: 'SAF123' }), null)
    assert.equal(shopperCode({ payment_status: 'submitted', mpesa_code: 'QK1' }), 'QK1')
    assert.equal(shopperCode({ payment_status: 'submitted', mpesa_code: null }), null)
})

test('markPaidPatch records the owner\'s mark but leaves the order payable after an Undo', () => {
    const out = markPaidPatch({ payment_status: 'submitted', mpesa_transaction_code: 'QK1' }, 'user-1', NOW)
    assert.equal(out.paid_confirmed_by, 'merchant')
    assert.equal(out.paid_confirmed_code, 'QK1')
    assert.equal(out.payment_status, 'submitted')
    assert.equal(orderIsPayable({ status: 'pending', metadata: out }), true)
    assert.equal('payment_status' in markPaidPatch({}, 'user-1', NOW), false)
})
