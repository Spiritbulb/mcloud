import { test } from 'node:test'
import assert from 'node:assert/strict'
import { guestCheckoutAllowed, parseGuestEmail, withGuestCheckout } from './guest-checkout-logic'

test('guest checkout is on unless the store turned it off', () => {
    assert.equal(guestCheckoutAllowed(null), true)
    assert.equal(guestCheckoutAllowed({}), true)
    assert.equal(guestCheckoutAllowed({ checkout: {} }), true)
    assert.equal(guestCheckoutAllowed({ checkout: { guestCheckout: true } }), true)
    assert.equal(guestCheckoutAllowed({ checkout: { guestCheckout: 'no' } }), true)
    assert.equal(guestCheckoutAllowed({ checkout: { guestCheckout: false } }), false)
})

test('withGuestCheckout keeps every other setting', () => {
    const before = { themeId: 'classic', contact: { email: 'a@b.co' }, checkout: { other: 1 } }
    assert.deepEqual(withGuestCheckout(before, false), {
        themeId: 'classic',
        contact: { email: 'a@b.co' },
        checkout: { other: 1, guestCheckout: false },
    })
    assert.deepEqual(withGuestCheckout(null, true), { checkout: { guestCheckout: true } })
    assert.equal(guestCheckoutAllowed(withGuestCheckout(before, false)), false)
    assert.equal(guestCheckoutAllowed(withGuestCheckout(before, true)), true)
})

test('a guest email is trimmed and lower-cased, and anything else is refused', () => {
    assert.equal(parseGuestEmail('  Jane@Example.CO.KE '), 'jane@example.co.ke')
    assert.equal(parseGuestEmail(''), null)
    assert.equal(parseGuestEmail('jane'), null)
    assert.equal(parseGuestEmail('jane@example'), null)
    assert.equal(parseGuestEmail('jane doe@example.com'), null)
    assert.equal(parseGuestEmail(`${'a'.repeat(250)}@b.co`), null)
    assert.equal(parseGuestEmail(42), null)
    assert.equal(parseGuestEmail(undefined), null)
})
