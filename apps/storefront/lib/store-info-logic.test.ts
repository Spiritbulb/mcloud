import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_STORE_INFO, storeInfoFrom } from './store-info-logic'

test('no store gives the defaults', () => {
    assert.deepEqual(storeInfoFrom(null, null), DEFAULT_STORE_INFO)
})

test('theme row wins, then settings.themeId, then classic', () => {
    assert.equal(storeInfoFrom({ settings: { themeId: 'old' }, currency: 'KES' }, 'studio').themeId, 'studio')
    assert.equal(storeInfoFrom({ settings: { themeId: 'old' }, currency: 'KES' }, null).themeId, 'old')
    assert.equal(storeInfoFrom({ settings: {}, currency: null }, null).themeId, 'classic')
})

test('currency, contact and guest checkout come from the row', () => {
    const info = storeInfoFrom({ settings: { contact: { email: ' a@b.co ' }, socialLinks: { whatsapp: '' } }, currency: 'USD' }, null)
    assert.equal(info.currency, 'USD')
    assert.deepEqual(info.contact, { email: 'a@b.co', whatsapp: null })
    assert.equal(typeof info.guestCheckout, 'boolean')
})
