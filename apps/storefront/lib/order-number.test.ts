import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newOrderNumber } from './order-number'

test('the shape every order-number check expects', () => {
    const n = newOrderNumber(1700000000000)
    assert.match(n, /^ORD-1700000000000-[A-Z0-9]{13}$/)
    assert.match(n, /^[A-Za-z0-9_-]{6,64}$/) // the order route's guard
})

test('the random part is the whole 64 bits, zero-padded', () => {
    assert.equal(newOrderNumber(1, Buffer.alloc(8)), 'ORD-1-0000000000000')
    assert.equal(newOrderNumber(1, Buffer.alloc(8, 0xff)), `ORD-1-${BigInt('18446744073709551615').toString(36).toUpperCase()}`)
})

test('two numbers in the same millisecond differ', () => {
    assert.notEqual(newOrderNumber(5), newOrderNumber(5))
})
