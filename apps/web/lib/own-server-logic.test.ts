import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canAddOwnServer, OWN_SERVER_LIMIT_PER_ORG, ownServerDetail, ownServerLimitError, ownServerOnline, ownServerTitleError, ownStateLabel } from './own-server-logic'
import { publicIpv4 } from './new-server-logic'
import type { AgentHealth } from './server-agent/types'

const NOW = Date.parse('2026-12-03T12:00:00Z')
const ago = (ms: number) => new Date(NOW - ms).toISOString()
const row = { upcloud_uuid: '0b7f0d6a-1111-4222-8333-444455556666', title: 'reverb' }

test('online within 3 minutes of the last heartbeat', () => {
  assert.equal(ownServerOnline(ago(10_000), NOW), true)
  assert.equal(ownServerOnline(ago(3 * 60_000), NOW), true)
})

test('offline after 3 minutes', () => {
  assert.equal(ownServerOnline(ago(3 * 60_000 + 1), NOW), false)
  assert.equal(ownServerOnline(null, NOW), false)
  assert.equal(ownServerOnline('not a date', NOW), false)
})

test('detail takes hostname, cores and memory from health.machine', () => {
  const health: AgentHealth = {
    version: '0.4.0',
    uptimeSeconds: 10,
    docker: { installed: true, running: true },
    machine: { hostname: 'reverb.lan', os: 'Ubuntu 24.04.1 LTS', cores: 8, memoryBytes: 16 * 1024 ** 3, ip: '192.168.1.20' },
  }
  const d = ownServerDetail(row, health, true)
  assert.equal(d.uuid, row.upcloud_uuid)
  assert.equal(d.title, 'reverb')
  assert.equal(d.hostname, 'reverb.lan')
  assert.equal(d.state, 'started')
  assert.equal(d.zone, 'own')
  assert.equal(d.plan, 'own')
  assert.equal(d.core_number, '8')
  assert.equal(d.memory_amount, String(16 * 1024))
  assert.equal(publicIpv4(d), '192.168.1.20')
})

test('detail without health keeps the row title and empty facts', () => {
  const d = ownServerDetail(row, null, false)
  assert.equal(d.hostname, 'reverb')
  assert.equal(d.state, 'stopped')
  assert.equal(d.core_number, '0')
  assert.equal(d.memory_amount, '0')
  assert.equal(publicIpv4(d), undefined)
  // An older agent answers health without machine facts.
  const old = ownServerDetail(row, { version: '0.3.0', uptimeSeconds: 1, docker: { installed: false, running: false } }, true)
  assert.equal(old.state, 'started')
  assert.equal(old.hostname, 'reverb')
  assert.equal(old.core_number, '0')
})

test('an own server reads as online or offline, never running or stopped', () => {
  assert.equal(ownStateLabel('started'), 'Online')
  assert.equal(ownStateLabel('stopped'), 'Offline')
})

test('a server name is required, at most 64 characters and free of control characters', () => {
  assert.equal(ownServerTitleError(''), 'Give the server a name.')
  assert.equal(ownServerTitleError('   '), 'Give the server a name.')
  assert.equal(ownServerTitleError('a'.repeat(65)), 'Keep the name under 64 characters.')
  assert.equal(ownServerTitleError('a'.repeat(64)), null)
  assert.equal(ownServerTitleError('re\nverb'), "The name can't contain control characters.")
  assert.equal(ownServerTitleError('re\u0000verb'), "The name can't contain control characters.")
  assert.equal(ownServerTitleError('reverb'), null)
})

test('the name is trimmed before it is checked', () => {
  assert.equal(ownServerTitleError('  reverb \t'), null)
  assert.equal(ownServerTitleError(` ${'a'.repeat(64)} `), null)
})

test('org owners and admins can add an own server; members and outsiders cannot', () => {
  assert.equal(canAddOwnServer('owner', false), true)
  assert.equal(canAddOwnServer('admin', false), true)
  assert.equal(canAddOwnServer('member', false), false)
  assert.equal(canAddOwnServer(null, false), false)
})

test('a platform admin still has to be a member of the org', () => {
  assert.equal(canAddOwnServer('member', true), true)
  assert.equal(canAddOwnServer(null, true), false)
})

test('the per-org limit refuses the one past it, and platform admins are not held to it', () => {
  const limit = OWN_SERVER_LIMIT_PER_ORG
  assert.equal(ownServerLimitError(0, false), null)
  assert.equal(ownServerLimitError(limit - 1, false), null)
  assert.match(ownServerLimitError(limit, false) ?? '', new RegExp(`${limit} of its ${limit} own servers`))
  assert.equal(ownServerLimitError(limit + 5, true), null)
  assert.match(ownServerLimitError(1, false, 1) ?? '', /1 of its 1 own server\./)
})
