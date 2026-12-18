import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TERMS_TICK_KEY, shouldAutoAccept, tickFlagFresh, tickFlagValue } from './shopper-terms-tick-logic'

test('acceptance is recorded only for a pending shopper who ticked the box', () => {
    assert.equal(shouldAutoAccept({ pendingTerms: true, ticked: true }), true)
    assert.equal(shouldAutoAccept({ pendingTerms: true, ticked: false }), false)
    assert.equal(shouldAutoAccept({ pendingTerms: false, ticked: true }), false)
})

test('the Google round trip carries the tick under one session key', () => {
    assert.equal(TERMS_TICK_KEY, 'mc-reach-terms-ticked')
})

test('a tick carried across Google counts only while fresh', () => {
    const now = 1_000_000_000_000
    assert.equal(tickFlagFresh(tickFlagValue(now), now + 60_000), true)
    assert.equal(tickFlagFresh(tickFlagValue(now), now + 11 * 60_000), false)
})

test('a missing or malformed tick flag never counts', () => {
    assert.equal(tickFlagFresh(null, 5), false)
    assert.equal(tickFlagFresh('1', 5), false)
    assert.equal(tickFlagFresh('abc', 5), false)
})
