import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyChange, doneMessage } from './order-changes-logic.ts'

const A = { id: 'a', order_number: '1041', status: 'pending', fulfillment_status: 'unfulfilled' }
const B = { id: 'b', order_number: '1042', status: 'paid', fulfillment_status: 'unfulfilled' }
const C = { id: 'c', order_number: '1043', status: 'paid', fulfillment_status: null }

test('Mark delivered changes only that order and remembers the old value', () => {
    const { orders, previous } = applyChange([A, B], 'b', { field: 'fulfillment_status', value: 'fulfilled' })
    assert.equal(orders[1].fulfillment_status, 'fulfilled')
    assert.equal(orders[0], A, 'other orders are the same objects')
    assert.deepEqual(previous, { field: 'fulfillment_status', value: 'unfulfilled' })
})

test('applying previous restores the order', () => {
    const first = applyChange([A, B], 'b', { field: 'fulfillment_status', value: 'fulfilled' })
    const back = applyChange(first.orders, 'b', first.previous!)
    assert.deepEqual(back.orders[1], B)
})

test('a missing fulfilment value is undone as unfulfilled (the action cannot write null)', () => {
    assert.deepEqual(applyChange([C], 'c', { field: 'fulfillment_status', value: 'fulfilled' }).previous, { field: 'fulfillment_status', value: 'unfulfilled' })
})

test('unknown order or a value already set changes nothing', () => {
    for (const [id, change] of [['zz', { field: 'status', value: 'paid' }], ['b', { field: 'status', value: 'paid' }]] as const) {
        const r = applyChange([A, B], id, change)
        assert.equal(r.previous, null)
        assert.deepEqual(r.orders, [A, B])
    }
})

test('toast copy', () => {
    assert.equal(doneMessage('1042', { field: 'fulfillment_status', value: 'fulfilled', label: 'Mark delivered' }), '#1042 marked delivered.')
    assert.equal(doneMessage('1042', { field: 'status', value: 'paid', label: 'Mark paid' }), '#1042 marked paid.')
    assert.equal(doneMessage('1042', { field: 'status', value: 'refunded', label: 'Refunded' }), '#1042 marked refunded.')
    assert.equal(doneMessage('1042', { field: 'fulfillment_status', value: 'partially_fulfilled', label: 'Mark partly delivered' }), '#1042 marked partly delivered.')
    assert.equal(doneMessage('1042', { field: 'status', value: 'pending', label: 'Back to waiting for payment' }), '#1042 marked waiting for payment.')
    assert.equal(doneMessage('1042', { field: 'fulfillment_status', value: 'unfulfilled', label: 'Not delivered yet' }), '#1042 marked not delivered.')
})
