// The manual M-Pesa code is submitted by an unauthenticated shopper holding the order number.
// It must not touch a paid or cancelled order, and repeats must not spam managers with pushes
// (found in the 2026-12-04 review).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isRejectedCode, mpesaCodeSubmission } from './mpesa-code-logic'

const pending = (meta: Record<string, unknown> = {}) => ({ status: 'pending', metadata: meta })

test('the first code on a pending order is accepted and notifies managers', () => {
    assert.deepEqual(mpesaCodeSubmission(pending()), { ok: true, notify: true, count: 1 })
})

test('a corrected code is accepted without another push', () => {
    assert.deepEqual(
        mpesaCodeSubmission(pending({ mpesa_transaction_code: 'ABC', mpesa_code_submissions: 1 })),
        { ok: true, notify: false, count: 2 },
    )
})

test('a fourth submission is refused', () => {
    assert.deepEqual(mpesaCodeSubmission(pending({ mpesa_code_submissions: 3 })), { ok: false, reason: 'too_many' })
})

test('a paid order is refused', () => {
    assert.deepEqual(mpesaCodeSubmission({ status: 'paid', metadata: {} }), { ok: false, reason: 'not_payable' })
    assert.deepEqual(mpesaCodeSubmission(pending({ payment_status: 'completed' })), { ok: false, reason: 'not_payable' })
})

test('a cancelled order is refused', () => {
    assert.deepEqual(mpesaCodeSubmission({ status: 'cancelled', metadata: null }), { ok: false, reason: 'not_payable' })
})

test('a resend after rejection notifies again', () => {
    assert.deepEqual(
        mpesaCodeSubmission(pending({ payment_status: 'code_rejected', mpesa_code_submissions: 1, mpesa_rejected_codes: ['QK1'] })),
        { ok: true, notify: true, count: 2 },
    )
})

test('the third rejection leaves the shopper at the cap', () => {
    assert.deepEqual(
        mpesaCodeSubmission(pending({ payment_status: 'code_rejected', mpesa_code_submissions: 3 })),
        { ok: false, reason: 'too_many' },
    )
})

test('a code the store already rejected is refused, whatever its case', () => {
    assert.equal(isRejectedCode({ mpesa_rejected_codes: ['QK1ABC'] }, 'qk1abc'), true)
    assert.equal(isRejectedCode({ mpesa_rejected_codes: ['QK1ABC'] }, 'QK2ABC'), false)
    assert.equal(isRejectedCode({}, 'QK1ABC'), false)
    assert.equal(isRejectedCode(null, 'QK1ABC'), false)
})
