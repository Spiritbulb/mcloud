import assert from 'node:assert/strict'
import { checkoutFingerprint, nextAttempt, type AttemptShape } from './checkout-attempt'

let n = 0
const newKey = () => `key-${++n}`

const shape: AttemptShape = {
    lines: [
        { productId: 'p1', variantId: 'v1', quantity: 2 },
        { productId: 'p2', variantId: 'p2', quantity: 1 }, // old clients send variantId === productId
    ],
    contact: { mpesaPhone: '0712345678', whatsapp: '' },
    paymentMethod: 'mpesa',
    deliveryZoneId: 'z1',
}
const fp = checkoutFingerprint(shape)

// Double tap, or Pay again after the prompt timed out: same cart, same key, so the same order.
const first = nextAttempt(null, fp, newKey)
assert.equal(first.key, 'key-1')
assert.equal(nextAttempt(first, fp, newKey).key, 'key-1')
assert.equal(nextAttempt(first, checkoutFingerprint({ ...shape, lines: [...shape.lines].reverse() }), newKey).key, 'key-1')
assert.equal(nextAttempt(first, checkoutFingerprint({ ...shape, lines: [shape.lines[0], { productId: 'p2', variantId: null, quantity: 1 }] }), newKey).key, 'key-1')
assert.equal(nextAttempt(first, checkoutFingerprint({ ...shape, contact: { ...shape.contact, mpesaPhone: ' 0712345678 ' } }), newKey).key, 'key-1')
assert.equal(nextAttempt(first, checkoutFingerprint({ ...shape, guestEmail: null }), newKey).key, 'key-1')

// Anything that changes the order starts a new attempt.
const changed: AttemptShape[] = [
    { ...shape, lines: [{ productId: 'p1', variantId: 'v1', quantity: 3 }, shape.lines[1]] },
    { ...shape, contact: { ...shape.contact, mpesaPhone: '0712345679' } },
    { ...shape, guestEmail: 'a@b.co' },
    { ...shape, details: { name: 'Jane' } },
    { ...shape, details: { address: 'Gate B' } },
    { ...shape, paymentMethod: 'paypal' },
    { ...shape, deliveryZoneId: 'z2' },
    { ...shape, deliveryZoneId: null },
]
for (const c of changed) {
    const next = nextAttempt(first, checkoutFingerprint(c), newKey)
    assert.notEqual(next.key, 'key-1')
}

console.log('checkout-attempt.test.ts: passed')
