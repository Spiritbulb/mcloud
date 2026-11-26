import { test } from 'node:test'
import assert from 'node:assert/strict'
import { availableActions, costLine, stopThenDelete, type ServerState } from './server-detail-logic.ts'

test('actions follow the state', () => {
    assert.deepEqual(availableActions('started'), { start: false, stop: true, restart: true, remove: true })
    assert.deepEqual(availableActions('stopped'), { start: true, stop: false, restart: false, remove: true })
    assert.deepEqual(availableActions('maintenance'), { start: false, stop: false, restart: false, remove: false })
    assert.deepEqual(availableActions('error'), { start: false, stop: false, restart: false, remove: true })
})

test('cost line', () => {
    assert.equal(costLine(null, true), 'Test server on reverb. Not billed.')
    assert.equal(costLine(1234, true), 'Test server on reverb. Not billed.')
    assert.equal(costLine(1234, false), 'KSh 12.34 an hour, about KSh 9,008 a month.')
    assert.equal(costLine(null, false), 'No billing record for this server.')
})

function fakeServer(states: ServerState[]) {
    const calls: string[] = []
    let i = 0
    return {
        calls,
        deps: {
            getState: async () => { calls.push('get'); return states[Math.min(i++, states.length - 1)] },
            stop: async () => { calls.push('stop') },
            remove: async () => { calls.push('remove') },
            wait: async () => {},
        },
    }
}

test('a stopped server is deleted at once', async () => {
    const s = fakeServer(['stopped'])
    await stopThenDelete('stopped', s.deps)
    assert.deepEqual(s.calls, ['remove'])
})

test('a running server is stopped, waited for, then deleted', async () => {
    const s = fakeServer(['maintenance', 'maintenance', 'stopped'])
    const steps: string[] = []
    await stopThenDelete('started', s.deps, { onStep: (m) => steps.push(m) })
    assert.deepEqual(s.calls, ['stop', 'get', 'get', 'get', 'remove'])
    assert.deepEqual(steps, ['Stopping the server…', 'Deleting the server…'])
})

test('gives up when the server does not stop', async () => {
    const s = fakeServer(['maintenance'])
    await assert.rejects(stopThenDelete('started', s.deps, { maxPolls: 3 }), /did not stop/)
    assert.ok(!s.calls.includes('remove'))
})

test('stops waiting if the server goes to error', async () => {
    const s = fakeServer(['error'])
    await assert.rejects(stopThenDelete('started', s.deps), /error/)
    assert.ok(!s.calls.includes('remove'))
})
