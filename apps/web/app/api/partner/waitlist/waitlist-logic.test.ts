// The waitlist confirmation email goes only to a new signup. Re-sending it on every repeat let
// anyone flood an inbox through spiritb.uk's public form (found in the 2026-12-04 review).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { waitlistInsertOutcome } from './waitlist-logic'

test('a clean insert is a new signup', () => {
    assert.equal(waitlistInsertOutcome(null), 'new')
})

test('a unique violation means already on the list', () => {
    assert.equal(waitlistInsertOutcome({ code: '23505' }), 'existing')
})

test('any other error is a failure', () => {
    assert.equal(waitlistInsertOutcome({ code: '08006' }), 'failed')
})

test('the route sends the email only for a new signup', () => {
    const src = readFileSync(path.join(import.meta.dirname, 'route.ts'), 'utf8')
    assert.doesNotMatch(src, /\.upsert\(/, 'an upsert cannot tell new from repeat')
    const send = src.indexOf('sendEmail(')
    const guard = src.lastIndexOf("outcome === 'existing'", send)
    assert.ok(guard !== -1 && guard < send, 'sendEmail must come after the existing-signup return')
})
