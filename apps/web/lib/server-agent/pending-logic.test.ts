import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pendingLabel, withPending, type ShownContainer } from './pending-logic.ts'

const row = (name: string, state: ShownContainer['state']): ShownContainer => ({
  id: name, name, image: 'nginx:alpine', state, status: '', ports: [], cpuPercent: 3, memoryBytes: 1024, restartCount: 0,
})

test('only the pressed row is marked, and the list is not changed in place', () => {
  const list = [row('web', 'running'), row('db', 'running')]
  const shown = withPending(list, { name: 'web', action: 'stop' })
  assert.equal(shown[0].pending, 'stop')
  assert.equal(shown[0].state, 'running', 'the state changes only when the agent says so')
  assert.equal(shown[1].pending, undefined)
  assert.equal(list[0].pending, undefined)
})

test('two actions in a row each mark their own row', () => {
  const list = [row('web', 'running'), row('db', 'exited')]
  const shown = withPending(withPending(list, { name: 'web', action: 'restart' }), { name: 'db', action: 'start' })
  assert.deepEqual(shown.map((c) => c.pending), ['restart', 'start'])
})

test('an unknown name changes nothing', () => {
  const list = [row('web', 'running')]
  assert.deepEqual(withPending(list, { name: 'gone', action: 'remove' }), list)
})

test('each action has words for the in-between state', () => {
  assert.equal(pendingLabel('start'), 'Starting…')
  assert.equal(pendingLabel('stop'), 'Stopping…')
  assert.equal(pendingLabel('restart'), 'Restarting…')
  assert.equal(pendingLabel('remove'), 'Removing…')
})
