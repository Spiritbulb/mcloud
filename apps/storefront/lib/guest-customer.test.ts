// Guest checkout attaches the order to a store customer. Shoppers who sign in are mapped to that
// row by email, so checkout must never write an email onto an existing row: doing so let anyone
// who knew a shopper's phone take over their account (found in the 2026-12-04 review).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { guestCustomerMatch, guestCustomerRefresh } from './orders'

test('a guest with a phone is matched on the phone', () => {
    assert.deepEqual(guestCustomerMatch('254700000001', 'a@b.co'), { column: 'mpesa_phone', value: '254700000001' })
})

test('a guest without a phone is matched on the email, never on a null phone', () => {
    assert.deepEqual(guestCustomerMatch(null, 'a@b.co'), { column: 'email', value: 'a@b.co' })
})

test('a guest with neither gets a new row', () => {
    assert.equal(guestCustomerMatch(null, null), null)
})

test('refreshing a matched row never changes its email', () => {
    const update = guestCustomerRefresh('254700000002')
    assert.deepEqual(update, { whatsapp_number: '254700000002' })
    assert.ok(!('email' in update))
})
