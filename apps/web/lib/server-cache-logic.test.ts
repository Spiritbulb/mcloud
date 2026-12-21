import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cachePatch, cacheRefreshPlan, refreshSplit, isStale, listRowFromCache, publicIpv4, SERVER_CACHE_MAX_AGE_MS } from './server-cache-logic.ts'

const NOW = Date.parse('2026-12-22T12:00:00Z')
const iso = (msAgo: number) => new Date(NOW - msAgo).toISOString()

test('a row never synced, unreadable or older than the limit is stale', () => {
  assert.equal(isStale(null, NOW), true)
  assert.equal(isStale('not a date', NOW), true)
  assert.equal(isStale(iso(SERVER_CACHE_MAX_AGE_MS + 1), NOW), true)
  assert.equal(isStale(iso(SERVER_CACHE_MAX_AGE_MS - 1), NOW), false)
})

test('publicIpv4 picks the public IPv4 only', () => {
  const ips = { ip_address: [
    { address: '10.0.0.2', family: 'IPv4', access: 'utility' },
    { address: '2a04::1', family: 'IPv6', access: 'public' },
    { address: '94.237.1.2', family: 'IPv4', access: 'public' },
  ] }
  assert.equal(publicIpv4({ ip_addresses: ips }), '94.237.1.2')
  assert.equal(publicIpv4({}), null)
})

test('a list report updates state but leaves the stored IP alone; a detail report sets it', () => {
  const base = { uuid: 'u', title: 'web', zone: 'de-fra1', plan: '1xCPU-1GB', state: 'stopped' }
  const now = iso(0)
  const listOnly = cachePatch(base, now)
  assert.equal(listOnly.state, 'stopped')
  assert.equal(listOnly.synced_at, now)
  assert.equal('public_ipv4' in listOnly, false)
  const detail = cachePatch({ ...base, ip_addresses: { ip_address: [{ address: '94.237.1.2', family: 'IPv4', access: 'public' }] } }, now)
  assert.equal(detail.public_ipv4, '94.237.1.2')
  const noIp = cachePatch({ ...base, ip_addresses: { ip_address: [] } }, now)
  assert.equal(noIp.public_ipv4, null)
})

test('listRowFromCache maps the stored copy to the table row', () => {
  assert.deepEqual(
    listRowFromCache({ upcloud_uuid: 'u', title: 'web', zone: 'de-fra1', plan: 'p', state: 'started', public_ipv4: '1.2.3.4', synced_at: null }),
    { uuid: 'u', title: 'web', zone: 'de-fra1', plan: 'p', state: 'started', ip: '1.2.3.4' },
  )
})

test('cacheRefreshPlan rewrites changed rows, stamps the rest and skips VMs it has no row for', () => {
  const rows = [
    { upcloud_uuid: 'a', title: 'web', zone: 'de-fra1', plan: 'p', state: 'started' },
    { upcloud_uuid: 'b', title: 'db', zone: 'de-fra1', plan: 'p', state: 'started' },
    { upcloud_uuid: 'gone', title: 'x', zone: 'de-fra1', plan: 'p', state: 'started' },
  ]
  const ips = { ip_address: [{ address: '1.2.3.4', family: 'IPv4', access: 'public' }] }
  const vms = [
    { uuid: 'a', title: 'web', zone: 'de-fra1', plan: 'p', state: 'started' },
    { uuid: 'b', title: 'db', zone: 'de-fra1', plan: 'p', state: 'stopped', ip_addresses: ips },
    { uuid: 'other', title: 'y', zone: 'de-fra1', plan: 'p', state: 'started' },
  ]
  const plan = cacheRefreshPlan(rows, vms)
  assert.deepEqual(plan.unchanged, ['a'])
  assert.deepEqual(plan.changed.map((c) => [c.uuid, c.state]), [['b', 'stopped']])
  assert.equal('ip_addresses' in plan.changed[0], false)
})

test('refreshSplit fetches never-checked rows now and old rows later', () => {
  const rows = [
    { upcloud_uuid: 'new', synced_at: null },
    { upcloud_uuid: 'old', synced_at: iso(SERVER_CACHE_MAX_AGE_MS * 2) },
    { upcloud_uuid: 'fresh', synced_at: iso(1000) },
  ]
  assert.deepEqual(refreshSplit(rows, NOW), { now: ['new'], later: ['old'] })
})
