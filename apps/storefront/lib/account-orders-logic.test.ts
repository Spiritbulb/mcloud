import { test } from 'node:test'
import assert from 'node:assert/strict'
import { greetingName, orderChip, orderTitle } from './account-orders-logic'

test('a cancelled order reads Cancelled in the danger tone', () => {
    assert.deepEqual(orderChip('cancelled', 'unfulfilled'), { label: 'Cancelled', tone: 'danger' })
})

test('a refunded order reads Refunded, muted', () => {
    assert.deepEqual(orderChip('refunded', null), { label: 'Refunded', tone: 'muted' })
})

test('an unpaid order is awaiting payment', () => {
    assert.deepEqual(orderChip('pending', 'unfulfilled'), { label: 'Awaiting payment', tone: 'waiting' })
})

test('a paid order that is not fulfilled is being prepared', () => {
    assert.deepEqual(orderChip('paid', 'unfulfilled'), { label: 'Paid · being prepared', tone: 'done' })
})

test('a paid, fulfilled order reads Fulfilled', () => {
    assert.deepEqual(orderChip('paid', 'fulfilled'), { label: 'Fulfilled', tone: 'done' })
})

test('the order title names the first item and how many more', () => {
    assert.equal(orderTitle([{ title: 'Gift Box' }]), 'Gift Box')
    assert.equal(orderTitle([{ title: 'Gift Box' }, { title: 'Lollipop' }]), 'Gift Box and 1 more')
    assert.equal(orderTitle([{ title: 'Gift Box' }, { title: 'A' }, { title: 'B' }]), 'Gift Box and 2 more')
    assert.equal(orderTitle([]), 'Order')
})

test('the greeting uses the first name, else the part of the email before @', () => {
    assert.equal(greetingName('Jane', 'jane@x.co'), 'Jane')
    assert.equal(greetingName('  ', 'jane.doe@x.co'), 'jane.doe')
    assert.equal(greetingName(null, null), 'there')
})
