import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cleanCode, isCodeReady } from './signup-code-logic'

test('cleanCode keeps digits only and caps the length', () => {
    assert.equal(cleanCode('123 456'), '123456')
    assert.equal(cleanCode('123-456'), '123456')
    assert.equal(cleanCode(' 12a3b4 '), '1234')
    assert.equal(cleanCode('12345678901234'), '1234567890')
    assert.equal(cleanCode(''), '')
})

test('isCodeReady accepts 6 to 10 digits', () => {
    assert.equal(isCodeReady('12345'), false)
    assert.equal(isCodeReady('123456'), true)
    assert.equal(isCodeReady('12345678'), true)
    assert.equal(isCodeReady('1234567890'), true)
    assert.equal(isCodeReady('12345678901'), false)
})
