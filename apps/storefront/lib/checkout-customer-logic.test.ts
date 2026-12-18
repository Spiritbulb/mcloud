import { test } from 'node:test'
import assert from 'node:assert/strict'
import { contactBackfill, normalizeContact } from './checkout-customer-logic'

test('an empty customer row gets both numbers', () => {
    assert.deepEqual(
        contactBackfill({ mpesa_phone: null, whatsapp_number: '' }, { mpesaPhone: '254700000001', whatsapp: '254700000001' }),
        { mpesa_phone: '254700000001', whatsapp_number: '254700000001' },
    )
})

test('a number the row already has is never overwritten', () => {
    assert.deepEqual(
        contactBackfill({ mpesa_phone: '254700000009', whatsapp_number: null }, { mpesaPhone: '254700000001', whatsapp: '254700000002' }),
        { whatsapp_number: '254700000002' },
    )
})

test('an all-empty contact changes nothing', () => {
    assert.deepEqual(contactBackfill({ mpesa_phone: null, whatsapp_number: null }, { mpesaPhone: null, whatsapp: null }), {})
})

test('normalizeContact trims, drops blanks and falls back to the phone for WhatsApp', () => {
    assert.deepEqual(normalizeContact({ mpesaPhone: ' 0712 ', whatsapp: '' }), { mpesaPhone: '0712', whatsapp: '0712' })
    assert.deepEqual(normalizeContact({ mpesaPhone: '0712', whatsapp: ' 0733 ' }), { mpesaPhone: '0712', whatsapp: '0733' })
    assert.deepEqual(normalizeContact(undefined), { mpesaPhone: null, whatsapp: null })
    assert.deepEqual(normalizeContact({ mpesaPhone: 42, whatsapp: {} }), { mpesaPhone: null, whatsapp: null })
})
