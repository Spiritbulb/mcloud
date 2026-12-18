import { test } from 'node:test'
import assert from 'node:assert/strict'
import { awaitingNewCode, lastRejectedCode, orderWhatsappLink, whatsappMessage } from './order-whatsapp-logic.ts'

const store = { name: 'Weird Candy', orderUrl: 'https://shop.example/orders/ORD-1' }
const order = { customer_phone: '0712 345 678', order_number: 'ORD-1', status: 'pending', payment_status: 'submitted' }

test('the link goes to the customer number in wa.me form', () => {
    const link = orderWhatsappLink(order, store)
    assert.ok(link?.startsWith('https://wa.me/254712345678?text='))
    assert.equal(decodeURIComponent(link!.split('text=')[1]), 'Hi, this is Weird Candy about your order ORD-1.')
})

test('no usable number, no link', () => {
    assert.equal(orderWhatsappLink({ ...order, customer_phone: null }, store), null)
    assert.equal(orderWhatsappLink({ ...order, customer_phone: 'call me' }, store), null)
})

test('after a rejected code the message names it and links the order page', () => {
    const rejected = { ...order, payment_status: 'code_rejected', rejected_codes: ['AAA111', 'BBB222'] }
    assert.ok(awaitingNewCode(rejected))
    assert.equal(lastRejectedCode(rejected), 'BBB222')
    const msg = whatsappMessage(rejected, store)
    assert.ok(msg.includes('M-Pesa code BBB222'))
    assert.ok(msg.endsWith(store.orderUrl))
})

test('a paid or resubmitted order gets the plain greeting', () => {
    assert.ok(!awaitingNewCode({ ...order, status: 'paid', payment_status: 'code_rejected' }))
    assert.equal(whatsappMessage({ ...order, rejected_codes: ['AAA111'] }, store), 'Hi, this is Weird Candy about your order ORD-1.')
})

test('rejected codes tolerate any stored shape', () => {
    assert.equal(lastRejectedCode({ rejected_codes: null }), null)
    assert.equal(lastRejectedCode({ rejected_codes: 'AAA' }), null)
    assert.equal(lastRejectedCode({ rejected_codes: [1, ''] }), null)
})
