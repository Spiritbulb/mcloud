import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TERMS_TICK_KEY, shouldAutoAccept } from './shopper-terms-tick-logic'

test('acceptance is recorded only for a pending shopper who ticked the box', () => {
    assert.equal(shouldAutoAccept({ pendingTerms: true, ticked: true }), true)
    assert.equal(shouldAutoAccept({ pendingTerms: true, ticked: false }), false)
    assert.equal(shouldAutoAccept({ pendingTerms: false, ticked: true }), false)
})

test('the Google round trip carries the tick under one session key', () => {
    assert.equal(TERMS_TICK_KEY, 'mc-reach-terms-ticked')
})
