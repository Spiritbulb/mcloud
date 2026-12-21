// PayPal used to send every buyer to the web origin: /cart there is a 404 and /orders/<n> is a
// merchant path, so a paying buyer never saw their order (2026-12-04 review).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { paypalCancelUrl, paypalReturnUrl } from './paypal-return'
import { storefrontUrl } from '@mcloud/merchant/storefront-url'

const base = storefrontUrl('duka', null)

test('success goes to the order page on the store', () => {
    assert.equal(paypalReturnUrl('duka', { ok: true, orderNumber: 'ORD-1-AB' }, 'https://web.test'), `${base}/orders/ORD-1-AB?payment=success`)
})

test('a failure goes to the store cart with the reason', () => {
    assert.equal(paypalReturnUrl('duka', { ok: false, reason: 'amount_mismatch' }, 'https://web.test'), `${base}/cart?payment=error&reason=amount_mismatch`)
})

test('with no known store, the platform home', () => {
    assert.equal(paypalReturnUrl(null, { ok: false, reason: 'missing_token' }, 'https://web.test/'), 'https://web.test/?payment=error&reason=missing_token')
})

test('cancel goes back to the store cart', () => {
    assert.equal(paypalCancelUrl('duka'), `${base}/cart?payment=cancelled`)
})

const capture = readFileSync(path.join(import.meta.dirname, '..', 'app', 'api', 'payments', 'paypal', 'capture-order', 'route.ts'), 'utf8')

test('the capture route only redirects through paypalReturnUrl', () => {
    assert.doesNotMatch(capture, /redirect\(`\$\{appUrl\}/)
})

test('an already-paid order is answered before capturing again', () => {
    assert.ok(capture.indexOf("order.status === 'paid'") < capture.indexOf('await capturePayPalOrder('))
})

test('create-order sends cancels back to the store', () => {
    const create = readFileSync(path.join(import.meta.dirname, '..', 'app', 'api', 'payments', 'paypal', 'create-order', 'route.ts'), 'utf8')
    assert.match(create, /cancel_url:[^\n]*paypalCancelUrl\(/)
})

test('capture refuses an order that is not pending before taking money', () => {
    assert.ok(capture.indexOf("order.status !== 'pending'") < capture.indexOf('await capturePayPalOrder('))
})

test('every order write in capture is guarded on a pending order', () => {
    const updates = capture.split('.update(').length - 1
    const guarded = capture.split(".eq('status', 'pending')").length - 1
    assert.equal(updates, 2)
    assert.equal(guarded, updates)
})

test('a failed order update is not reported to the shopper as success', () => {
    assert.match(capture, /if \(error\) \{[\s\S]*?return fail\('record_failed'\)/)
})
