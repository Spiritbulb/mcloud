import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cleanCode, isCodeReady, isEmailNotConfirmed, codeErrorMessage } from './signup-code-logic'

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

test('isEmailNotConfirmed reads the error code, then the message', () => {
    assert.equal(isEmailNotConfirmed({ code: 'email_not_confirmed', message: '' }), true)
    assert.equal(isEmailNotConfirmed({ message: 'Email not confirmed' }), true)
    assert.equal(isEmailNotConfirmed({ code: 'invalid_credentials', message: 'Invalid login credentials' }), false)
    assert.equal(isEmailNotConfirmed(null), false)
})

test('codeErrorMessage maps known codes and falls back', () => {
    assert.match(codeErrorMessage({ code: 'otp_expired' }), /expired/)
    assert.match(codeErrorMessage({ code: 'over_email_send_rate_limit' }), /Too many/)
    assert.match(codeErrorMessage({ code: 'over_request_rate_limit' }), /Too many/)
    assert.match(codeErrorMessage({ code: 'something_else' }), /could not check/)
    assert.match(codeErrorMessage(null), /could not check/)
})
