import { test } from 'node:test'
import assert from 'node:assert/strict'
import { contactEmailOf, parseContactEmail, withContactEmail } from './contact-email-logic.ts'

test('a plain address is trimmed and lower-cased', () => {
    assert.deepEqual(parseContactEmail('  Orders@Shop.CO.KE '), { email: 'orders@shop.co.ke' })
})

test('empty input clears the address', () => {
    assert.deepEqual(parseContactEmail(''), { email: null })
    assert.deepEqual(parseContactEmail('   '), { email: null })
    assert.deepEqual(parseContactEmail(null), { email: null })
})

test('anything that is not a plain address is refused', () => {
    for (const bad of ['shop', 'a@b', 'a b@c.com', 'a@b.com?subject=x', '<a@b.com>', 'a@b.com, c@d.com', 'x'.repeat(250) + '@b.com', 42]) {
        assert.ok('error' in parseContactEmail(bad), String(bad))
    }
})

test('reading the stored address tolerates any settings shape', () => {
    assert.equal(contactEmailOf({ contact: { email: 'a@b.com' } }), 'a@b.com')
    assert.equal(contactEmailOf({ contact: 'x' }), '')
    assert.equal(contactEmailOf(null), '')
    assert.equal(contactEmailOf([]), '')
})

test('setting the address keeps other settings and contact fields', () => {
    const before = { themeId: 'classic', contact: { phone: '0700', email: 'old@b.com' } }
    assert.deepEqual(withContactEmail(before, 'new@b.com'), { themeId: 'classic', contact: { phone: '0700', email: 'new@b.com' } })
    assert.deepEqual(withContactEmail(before, null), { themeId: 'classic', contact: { phone: '0700' } })
    assert.deepEqual(withContactEmail(null, 'a@b.com'), { contact: { email: 'a@b.com' } })
    assert.deepEqual(before.contact.email, 'old@b.com')
})
