import assert from 'node:assert/strict'
import { chunk, pushFailures, selectRecipients, splitByProject, type PushMessage } from './push-logic'

const msg = (to: string): PushMessage => ({ to, title: 't', body: 'b', data: {} })

// chunk
assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]])
assert.deepEqual(chunk([], 100), [])

// splitByProject: the real response Expo gives when merchant-app and Reach tokens share a request.
const batch = [msg('A'), msg('B'), msg('C'), msg('D')]
const mixed = {
    errors: [{
        code: 'PUSH_TOO_MANY_EXPERIENCE_IDS',
        message: 'All push notification messages in the same request must be for the same project',
        details: { '@team/mcloud-mobile': ['B', 'A'], '@team/reach': ['C'] },
    }],
}
assert.deepEqual(splitByProject(batch, mixed), [[msg('A'), msg('B')], [msg('C')], [msg('D')]]) // D unlisted: sent alone
assert.equal(splitByProject(batch, { data: [] }), null)
assert.equal(splitByProject(batch, { errors: [{ code: 'OTHER' }] }), null)
assert.equal(splitByProject(batch, null), null)
// A token listed under two projects is only sent once.
assert.deepEqual(splitByProject([msg('A')], { errors: [{ code: 'PUSH_TOO_MANY_EXPERIENCE_IDS', details: { x: ['A'], y: ['A'] } }] }), [[msg('A')]])

// pushFailures
assert.deepEqual(pushFailures(batch.slice(0, 2), true, { data: [{ status: 'ok', id: '1' }, { status: 'ok', id: '2' }] }), [])
assert.deepEqual(
    pushFailures(batch.slice(0, 2), true, {
        data: [
            { status: 'ok', id: '1' },
            { status: 'error', message: 'Unable to retrieve the FCM server key', details: { error: 'InvalidCredentials' } },
        ],
    }),
    [{ token: 'B', error: 'InvalidCredentials', message: 'Unable to retrieve the FCM server key' }],
)
assert.deepEqual(pushFailures(batch, false, mixed), [
    { token: null, error: 'PUSH_TOO_MANY_EXPERIENCE_IDS', message: mixed.errors[0].message },
])
assert.deepEqual(pushFailures(batch, true, null), [{ token: null, error: 'REQUEST_FAILED', message: 'Expo did not return tickets' }])

console.log('push-logic tests passed')

// selectRecipients
const rows = [
    { user_id: 'u1', expo_push_token: 'A', app: 'reach' },
    { user_id: 'u1', expo_push_token: 'B', app: null },
    { user_id: 'u2', expo_push_token: 'C', app: 'reach' },
    { user_id: 'u3', expo_push_token: 'A', app: 'reach' },
]
assert.deepEqual(selectRecipients(rows, { optedOut: new Set() }), ['A', 'B', 'C'])
// Reach promotions: unlabelled tokens (B) and opted-out users (u2 -> C) are skipped.
assert.deepEqual(selectRecipients(rows, { app: 'reach', optedOut: new Set(['u2']) }), ['A'])
assert.deepEqual(selectRecipients([], { optedOut: new Set() }), [])
