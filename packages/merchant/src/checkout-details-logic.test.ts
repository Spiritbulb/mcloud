import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
    DETAILS_MAX, NAME_MAX, cartLineLabel, cartLineName, checkoutDetailsError, deliverTo, nameParts,
    parseCheckoutDetails, shippingAddressFor,
} from './checkout-details-logic'

test('details are trimmed, whitespace collapsed, capped, and blanks become null', () => {
    assert.deepEqual(parseCheckoutDetails({ name: '  Jane   Wanjiru ', address: ' Kahawa House,\n 3rd floor ' }), {
        name: 'Jane Wanjiru',
        address: 'Kahawa House, 3rd floor',
    })
    assert.deepEqual(parseCheckoutDetails({ name: '', address: '   ' }), { name: null, address: null })
    assert.deepEqual(parseCheckoutDetails({ name: 42, address: {} }), { name: null, address: null })
    assert.deepEqual(parseCheckoutDetails(undefined), { name: null, address: null })
    assert.equal(parseCheckoutDetails({ name: 'a'.repeat(500) }).name?.length, NAME_MAX)
    assert.equal(parseCheckoutDetails({ address: 'b'.repeat(500) }).address?.length, DETAILS_MAX)
})

test('checkout needs a name', () => {
    assert.equal(checkoutDetailsError({ name: '  ' }), 'Enter your full name')
    assert.equal(checkoutDetailsError({ name: 'Jane' }), null)
})

test('the stored address keeps only what was given, under the Reach keys', () => {
    assert.deepEqual(shippingAddressFor({ name: 'Jane', address: 'Gate B' }, 'Nairobi CBD'), { name: 'Jane', area: 'Nairobi CBD', address: 'Gate B' })
    assert.deepEqual(shippingAddressFor({ name: 'Jane', address: null }, null), { name: 'Jane' })
    assert.equal(shippingAddressFor({ name: null, address: null }, null), null)
})

test('deliverTo reads what checkout and Reach store, and nothing else', () => {
    assert.deepEqual(deliverTo({ name: 'Jane', area: 'CBD', address: 'Gate B', phone: '07' }), { name: 'Jane', area: 'CBD', address: 'Gate B' })
    assert.deepEqual(deliverTo({ area: 'CBD' }), { name: null, area: 'CBD', address: null })
    assert.equal(deliverTo({ street: '1 Moi Ave' }), null)
    assert.equal(deliverTo(null), null)
    assert.equal(deliverTo(['x']), null)
})

test('a full name splits into first word and the rest', () => {
    assert.deepEqual(nameParts('Jane Wanjiru Kamau'), { first_name: 'Jane', last_name: 'Wanjiru Kamau' })
    assert.deepEqual(nameParts(' Jane '), { first_name: 'Jane', last_name: '' })
})

test('cart line names drop the "Default" option', () => {
    assert.equal(cartLineName('Rainbow Lollipops (pack of 10) - Default'), 'Rainbow Lollipops (pack of 10)')
    assert.equal(cartLineName('Tee - Large'), 'Tee - Large')
    assert.equal(cartLineLabel('Tee', 'Large'), 'Tee - Large')
    assert.equal(cartLineLabel('Lollipops', 'Default'), 'Lollipops')
    assert.equal(cartLineLabel('Lollipops', null), 'Lollipops')
})
