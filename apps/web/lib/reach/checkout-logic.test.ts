import assert from 'node:assert/strict'
import { cartFingerprint, payerTag, readIdempotencyKey, retryAction, sameCheckout } from './checkout-logic'

// Keys: optional for old builds, strict when sent.
assert.deepEqual(readIdempotencyKey(undefined), { ok: true, key: null })
assert.deepEqual(readIdempotencyKey(''), { ok: true, key: null })
assert.deepEqual(readIdempotencyKey('3f2b1c9e-7d4a-4b8e-9f00-1a2b3c4d5e6f'), { ok: true, key: '3f2b1c9e-7d4a-4b8e-9f00-1a2b3c4d5e6f' })
assert.deepEqual(readIdempotencyKey('short'), { ok: false })
assert.deepEqual(readIdempotencyKey('has space in it'), { ok: false })
assert.deepEqual(readIdempotencyKey(12345678), { ok: false })
assert.deepEqual(readIdempotencyKey('x'.repeat(101)), { ok: false })

assert.equal(payerTag({ shopperId: 'abc' }), 's:abc')
assert.equal(payerTag({ userId: 'auth0|1' }), 'u:auth0|1')
assert.equal(payerTag({}), null)

// A resent cart is recognised, however the app ordered the lines or wrote the phone.
const base = {
    payer: 's:1',
    phone: '0712345678',
    areaId: 'area-1',
    address: 'Kimathi St, Block B',
    lines: new Map([['p1', 2], ['p2', 1]]),
}
const fp = cartFingerprint(base)
assert.equal(fp, cartFingerprint({ ...base, phone: '+254712345678', lines: new Map([['p2', 1], ['p1', 2]]) }))
assert.equal(fp, cartFingerprint({ ...base, address: 'kimathi st, block b' }))
// Anything that changes the order makes a different fingerprint.
assert.notEqual(fp, cartFingerprint({ ...base, lines: new Map([['p1', 3], ['p2', 1]]) }))
assert.notEqual(fp, cartFingerprint({ ...base, areaId: 'area-2' }))
assert.notEqual(fp, cartFingerprint({ ...base, phone: '0712345679' }))
assert.notEqual(fp, cartFingerprint({ ...base, payer: 's:2' }))
assert.equal(fp.length, 32)

// Double tap: the second request lands while the first has no payment row yet. Same order, no prompt.
assert.equal(retryAction('pending', null), 'return')
// Poll timed out and the shopper tapped Pay again while the prompt is still on their phone.
assert.equal(retryAction('pending', 'pending'), 'return')
// It was paid after all (e.g. the webhook came in late). Same order, no second charge.
assert.equal(retryAction('paid', 'success'), 'return')
assert.equal(retryAction('pending', 'success'), 'return')
// The prompt failed, was cancelled or ran out: prompt again for the same order.
assert.equal(retryAction('pending', 'failed'), 'reprompt')
assert.equal(retryAction('pending', 'cancelled'), 'reprompt')
assert.equal(retryAction('pending', 'expired'), 'reprompt')
// A cancelled order is not reopened.
assert.equal(retryAction('cancelled', 'failed'), 'closed')
assert.equal(retryAction('refunded', null), 'closed')

assert.equal(sameCheckout({ payer: 's:1', fingerprint: fp }, 's:1', fp), 'same')
assert.equal(sameCheckout({ payer: 's:1', fingerprint: fp }, 's:1', 'other'), 'changed')
assert.equal(sameCheckout({ payer: 's:2', fingerprint: fp }, 's:1', fp), 'not-yours')
assert.equal(sameCheckout(null, 's:1', fp), 'not-yours')

console.log('reach checkout-logic: passed')
