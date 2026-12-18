import { test } from 'node:test'
import assert from 'node:assert/strict'
import { exactIlike } from './customer-auth-logic'

test('exactIlike escapes backslash, percent and underscore', () => {
    assert.equal(exactIlike('a_b%c\\d@x.co'), 'a\\_b\\%c\\\\d@x.co')
})

test('exactIlike leaves an ordinary email unchanged', () => {
    assert.equal(exactIlike('jane@x.co'), 'jane@x.co')
})
