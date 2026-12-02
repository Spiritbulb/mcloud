import { test } from 'node:test'
import assert from 'node:assert/strict'
import { agentLiveness, livenessMessage } from './heartbeat-logic.ts'

const NOW = Date.parse('2026-12-02T12:00:00Z')
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString()

test('agentLiveness', () => {
  assert.equal(agentLiveness({ serverState: 'stopped', lastSeenAt: ago(1), healthOk: false, now: NOW }), 'stopped')
  assert.equal(agentLiveness({ serverState: 'started', lastSeenAt: null, healthOk: true, now: NOW }), 'ok')
  assert.equal(agentLiveness({ serverState: 'started', lastSeenAt: ago(2), healthOk: false, now: NOW }), 'unreachable')
  assert.equal(agentLiveness({ serverState: 'started', lastSeenAt: ago(4), healthOk: false, now: NOW }), 'silent')
  assert.equal(agentLiveness({ serverState: 'started', lastSeenAt: null, healthOk: false, now: NOW }), 'silent')
})

test('livenessMessage says which problem it is', () => {
  assert.equal(livenessMessage('ok', null, NOW), null)
  assert.equal(livenessMessage('stopped', null, NOW), null)
  assert.match(livenessMessage('unreachable', ago(1), NOW) ?? '', /port 7443/)
  assert.match(livenessMessage('silent', ago(12), NOW) ?? '', /hasn't checked in for 12 minutes/)
  assert.match(livenessMessage('silent', null, NOW) ?? '', /hasn't checked in yet/)
})
