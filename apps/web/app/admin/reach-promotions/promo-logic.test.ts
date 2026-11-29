import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
    TITLE_MAX,
    MESSAGE_MAX,
    DUPLICATE_WINDOW_MS,
    reachRecipientIds,
    validatePromotion,
    isDuplicatePromotion,
} from './promo-logic.ts'

const row = (user_id: string, app: string | null, expo_push_token = `ExponentPushToken[${user_id}-${app}]`) => ({ user_id, app, expo_push_token })

test('counts distinct users with a reach token', () => {
    const ids = reachRecipientIds([row('a', 'reach'), row('a', 'reach', 'ExponentPushToken[a2]'), row('b', 'reach')], new Set())
    assert.deepEqual(ids.sort(), ['a', 'b'])
})

test('ignores unlabelled and other-app tokens', () => {
    assert.deepEqual(reachRecipientIds([row('a', null), row('b', 'mcloud'), row('c', 'reach')], new Set()), ['c'])
})

test('a user with a reach token and a merchant token counts once, if opted in', () => {
    assert.deepEqual(reachRecipientIds([row('a', null), row('a', 'reach')], new Set()), ['a'])
})

test('drops opted-out users', () => {
    assert.deepEqual(reachRecipientIds([row('a', 'reach'), row('b', 'reach')], new Set(['a'])), ['b'])
})

test('drops empty tokens', () => {
    assert.deepEqual(reachRecipientIds([row('a', 'reach', '')], new Set()), [])
})

test('validatePromotion trims and requires both fields', () => {
    assert.deepEqual(validatePromotion('  Hi ', ' Body '), { ok: true, title: 'Hi', message: 'Body' })
    assert.equal(validatePromotion('', 'x').ok, false)
    assert.equal(validatePromotion('x', '   ').ok, false)
    assert.equal(validatePromotion(undefined, 'x').ok, false)
    assert.equal(validatePromotion(5 as unknown, 'x').ok, false)
})

test('validatePromotion enforces length limits', () => {
    assert.equal(validatePromotion('a'.repeat(TITLE_MAX), 'b'.repeat(MESSAGE_MAX)).ok, true)
    assert.equal(validatePromotion('a'.repeat(TITLE_MAX + 1), 'b').ok, false)
    assert.equal(validatePromotion('a', 'b'.repeat(MESSAGE_MAX + 1)).ok, false)
})

const NOW = Date.parse('2026-11-29T12:00:00Z')
const sent = (title: string, message: string, msAgo: number) => ({
    created_at: new Date(NOW - msAgo).toISOString(),
    after: { title, message, recipients: 3 },
})

test('duplicate: identical title+message inside the window', () => {
    assert.equal(isDuplicatePromotion([sent('T', 'M', 60_000)], 'T', 'M', NOW), true)
})

test('not duplicate: older than the window, or different text', () => {
    assert.equal(isDuplicatePromotion([sent('T', 'M', DUPLICATE_WINDOW_MS + 1000)], 'T', 'M', NOW), false)
    assert.equal(isDuplicatePromotion([sent('T', 'M2', 1000)], 'T', 'M', NOW), false)
    assert.equal(isDuplicatePromotion([{ created_at: 'garbage', after: null }], 'T', 'M', NOW), false)
})
