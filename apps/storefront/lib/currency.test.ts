// The cart and checkout used to show every store's prices as KSh and convert them to USD for
// PayPal, so a USD store's $50 read "KSh 50.00" and PayPal said ~$0.39 (2026-12-04 review).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatMoney, inKes, inUsd } from './currency'

test('amounts are shown in the store\'s currency', () => {
    assert.equal(formatMoney(1500, 'KES'), 'KSh 1,500.00')
    assert.equal(formatMoney(50, 'USD'), '$50.00')
    assert.equal(formatMoney(50, 'usd'), '$50.00')
})

test('M-Pesa is shown in shillings, PayPal in dollars, at the one platform rate', () => {
    assert.equal(inKes(1500, 'KES'), 1500)
    assert.equal(inKes(50, 'USD'), 6494) // rounded up, as M-Pesa is charged
    assert.equal(inUsd(50, 'USD'), 50)
    assert.equal(inUsd(1000, 'KES'), 7.7)
})
