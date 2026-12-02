import test from 'node:test'
import assert from 'node:assert/strict'
import { isManaged, instanceName, toServer, pendingToServer } from './map.ts'
import type { LxdInstance } from './lxd-types.ts'

const UUID = '3f2a9c1e-5b7d-4e21-9a10-0c6d8f2b7a44'

function inst(over: Partial<LxdInstance> = {}): LxdInstance {
  return {
    name: 'up-3f2a9c1e',
    status: 'Running',
    config: {
      'user.upcloud.uuid': UUID,
      'user.upcloud.title': 'web',
      'user.upcloud.hostname': 'web.example',
      'user.upcloud.zone': 'nl-ams1',
      'user.upcloud.plan': 'STARTER-2xCPU-2GB',
    },
    ...over,
  }
}

test('isManaged requires user.upcloud.uuid', () => {
  assert.equal(isManaged(inst()), true)
  assert.equal(isManaged(inst({ config: { 'user.upcloud.title': 'x' } })), false)
  assert.equal(isManaged(inst({ config: {} })), false)
})

test('instanceName uses first 8 hex chars', () => {
  assert.equal(instanceName(UUID), 'up-3f2a9c1e')
})

test('status mapping', () => {
  const state = (status: string, busy = false) => toServer(inst({ status }), busy).state
  assert.equal(state('Running'), 'started')
  assert.equal(state('Stopped'), 'stopped')
  assert.equal(state('Error'), 'error')
  assert.equal(state('Frozen'), 'error')
  assert.equal(state('Starting'), 'maintenance')
  assert.equal(state('Stopping'), 'maintenance')
  for (const s of ['Running', 'Stopped', 'Error', 'Frozen']) assert.equal(state(s, true), 'maintenance')
})

test('fields come from config and plan', () => {
  const s = toServer(inst(), false)
  assert.equal(s.uuid, UUID)
  assert.equal(s.title, 'web')
  assert.equal(s.hostname, 'web.example')
  assert.equal(s.zone, 'nl-ams1')
  assert.equal(s.plan, 'STARTER-2xCPU-2GB')
  assert.equal(s.core_number, '2')
  assert.equal(s.memory_amount, '2048')
})

test('unknown plan falls back to limits config, else 0', () => {
  const config = { ...inst().config, 'user.upcloud.plan': 'NOPE' }
  const a = toServer(inst({ config: { ...config, 'limits.cpu': '4', 'limits.memory': '3GiB' } }), false)
  assert.equal(a.core_number, '4')
  assert.equal(a.memory_amount, '3GiB')
  const b = toServer(inst({ config }), false)
  assert.equal(b.core_number, '0')
  assert.equal(b.memory_amount, '0')
})

test('ip addresses: global IPv4 on non-lo interfaces only', () => {
  const s = toServer(inst({
    state: {
      network: {
        lo: { addresses: [{ family: 'inet', address: '127.0.0.1', scope: 'local' }] },
        enp5s0: {
          addresses: [
            { family: 'inet', address: '10.1.2.3', scope: 'global' },
            { family: 'inet', address: '169.254.1.1', scope: 'link' },
            { family: 'inet6', address: 'fd42::1', scope: 'global' },
          ],
        },
      },
    },
  }), false)
  assert.deepEqual(s.ip_addresses, { ip_address: [{ address: '10.1.2.3', family: 'IPv4', access: 'public' }] })
})

test('ip addresses: bridges the guest creates (docker0, br-*, veth*) are not the server address', () => {
  // LXD lists every guest interface; docker0 sorts before enp5s0 once Docker is installed.
  const s = toServer(inst({
    state: {
      network: {
        docker0: { addresses: [{ family: 'inet', address: '172.17.0.1', scope: 'global' }] },
        'br-0a1b2c3d4e5f': { addresses: [{ family: 'inet', address: '172.18.0.1', scope: 'global' }] },
        veth1234: { addresses: [{ family: 'inet', address: '172.19.0.1', scope: 'global' }] },
        enp5s0: { addresses: [{ family: 'inet', address: '10.77.0.191', scope: 'global' }] },
      },
    },
  }), false)
  assert.deepEqual(s.ip_addresses, { ip_address: [{ address: '10.77.0.191', family: 'IPv4', access: 'public' }] })
})

test('no network gives empty ip list', () => {
  assert.deepEqual(toServer(inst(), false).ip_addresses, { ip_address: [] })
  assert.deepEqual(toServer(inst({ state: null }), false).ip_addresses, { ip_address: [] })
})

test('pendingToServer', () => {
  const p = { uuid: UUID, title: 't', hostname: 'h', zone: 'nl-ams1', plan: 'STARTER-1xCPU-1GB' }
  const s = pendingToServer(p)
  assert.equal(s.state, 'maintenance')
  assert.equal(s.core_number, '1')
  assert.equal(s.memory_amount, '1024')
  assert.deepEqual(s.ip_addresses, { ip_address: [] })
  assert.equal(pendingToServer({ ...p, failed: 'boom' }).state, 'error')
})

test('labels come back in UpCloud shape; a server without them has an empty list', () => {
  assert.deepEqual(toServer(inst(), false).labels, { label: [] })
  const broken = inst({ config: { ...inst().config, 'user.upcloud.labels': '{not json' } })
  assert.deepEqual(toServer(broken, false).labels, { label: [] })
  assert.deepEqual(pendingToServer({ uuid: UUID, title: 't', hostname: 'h', zone: 'z', plan: 'p', labels: { a: 'b' } }).labels, { label: [{ key: 'a', value: 'b' }] })
})
