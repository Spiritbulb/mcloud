import test from 'node:test'
import assert from 'node:assert/strict'
import { parseCreate, assertCapacity, cloudInit, instanceRequest } from './create.ts'
import { TEMPLATES, findPlan, ZONE_ID } from './catalog.ts'
import { ApiError } from './errors.ts'
import type { LxdInstance, Pending } from './lxd-types.ts'

const TPL = TEMPLATES[0]
const UUID = '3f2a9c1e-5b7d-4e21-9a10-0c6d8f2b7a44'

function body(over: Record<string, unknown> = {}, storage: Record<string, unknown>[] | null = null): unknown {
  return {
    server: {
      title: 'web',
      hostname: 'web1.example.com',
      zone: 'nl-ams1',
      plan: 'STARTER-1xCPU-1GB',
      metadata: 'yes',
      storage_devices: {
        storage_device: storage ?? [{ action: 'clone', storage: TPL.uuid, title: 'web disk', size: 25 }],
      },
      networking: { interfaces: { interface: [{ type: 'public', ip_addresses: { ip_address: [{ family: 'IPv4' }] } }] } },
      login_user: { username: 'root', ssh_keys: { ssh_key: ['ssh-ed25519 AAA k'] } },
      ...over,
    },
  }
}

function rejects(b: unknown, field: string): void {
  assert.throws(
    () => parseCreate(b),
    (e: unknown) => e instanceof ApiError && e.status === 400 && e.code === 'INVALID_REQUEST' && e.message.includes(field),
  )
}

test('parseCreate accepts the createServer shape', () => {
  const s = parseCreate(body())
  assert.equal(s.title, 'web')
  assert.equal(s.hostname, 'web1.example.com')
  assert.equal(s.plan.name, 'STARTER-1xCPU-1GB')
  assert.equal(s.template.uuid, TPL.uuid)
  assert.equal(s.sizeGb, 25)
  assert.deepEqual(s.sshKeys, ['ssh-ed25519 AAA k'])
})

test('parseCreate rejects bad fields naming them', () => {
  rejects(body({ title: undefined }), 'title')
  rejects(body({ hostname: 'bad_host' }), 'hostname')
  rejects(body({ zone: 'de-fra1' }), 'zone')
  rejects(body({ plan: 'NOPE' }), 'plan')
  rejects(body({}, [{ action: 'clone', storage: 'nope', size: 25 }]), 'storage')
  rejects(body({}, [{ action: 'create', storage: TPL.uuid, size: 25 }]), 'action')
  rejects(body({}, [
    { action: 'clone', storage: TPL.uuid, size: 25 },
    { action: 'clone', storage: TPL.uuid, size: 25 },
  ]), 'storage_device')
  rejects(body({}, [{ action: 'clone', storage: TPL.uuid, size: 9 }]), 'size')
  rejects(body({}, [{ action: 'clone', storage: TPL.uuid, size: 51 }]), 'size')
  rejects(null, 'server')
})

test('parseCreate accepts size bounds and missing ssh keys', () => {
  assert.equal(parseCreate(body({}, [{ action: 'clone', storage: TPL.uuid, size: 10 }])).sizeGb, 10)
  assert.equal(parseCreate(body({}, [{ action: 'clone', storage: TPL.uuid, size: 50 }])).sizeGb, 50)
  assert.deepEqual(parseCreate(body({ login_user: { username: 'root' } })).sshKeys, [])
})

function managed(mem: string, uuid = UUID): LxdInstance {
  return { name: 'up-x', status: 'Running', config: { 'user.upcloud.uuid': uuid, 'limits.memory': mem } }
}

test('assertCapacity enforces the memory cap', () => {
  const m = [managed('2048MiB'), managed('2GiB'), managed('3GB')] // 7168
  const one = findPlan('STARTER-1xCPU-1GB')!
  const two = findPlan('STARTER-1xCPU-2GB')!
  assertCapacity(m, [], one, 8192)
  assert.throws(
    () => assertCapacity(m, [], two, 8192),
    (e: unknown) => e instanceof ApiError && e.status === 409 && e.code === 'INSUFFICIENT_RESOURCES',
  )
})

test('assertCapacity counts pending, skips failed and already-managed ones, unparsable is 0', () => {
  const one = findPlan('STARTER-1xCPU-1GB')!
  const two = findPlan('STARTER-1xCPU-2GB')!
  const p = (uuid: string, failed?: string): Pending => ({ uuid, title: 't', hostname: 'h', zone: ZONE_ID, plan: two.name, failed })
  const m = [managed('garbage', 'a')]
  assertCapacity(m, [p('b', 'boom'), p('a')], two, 2048)
  assert.throws(
    () => assertCapacity(m, [p('b')], one, 2048),
    (e: unknown) => e instanceof ApiError && e.status === 409 && e.code === 'INSUFFICIENT_RESOURCES',
  )
})

test('cloudInit renders hostname, root login and quoted keys', () => {
  const y = cloudInit('web1', ['ssh-ed25519 AAA k'])
  assert.ok(y.startsWith('#cloud-config\n'))
  assert.ok(y.includes('hostname: "web1"'))
  assert.ok(y.includes('disable_root: false'))
  assert.match(y, /ssh_authorized_keys:\n\s+- "ssh-ed25519 AAA k"/)
})

test('parseCreate rejects multi-line ssh keys', () => {
  rejects(body({ login_user: { username: 'root', ssh_keys: { ssh_key: ['ssh-ed25519 AAA\nruncmd: [x]'] } } }), 'ssh_key')
  rejects(body({ login_user: { username: 'root', ssh_keys: { ssh_key: ['ssh-ed25519 AAA\rx'] } } }), 'ssh_key')
})

test('cloudInit keeps hostile keys and odd hostnames as scalars', () => {
  const key = 'ssh-ed25519 AAA" runcmd: [x]'
  const y = cloudInit('no', [key])
  const top = y.split('\n').filter(l => /^[a-z_]+:/.test(l)).map(l => l.split(':')[0])
  assert.deepEqual(top, ['hostname', 'manage_etc_hosts', 'disable_root', 'ssh_authorized_keys'])
  assert.ok(y.includes('hostname: "no"'))
  const line = y.split('\n').find(l => l.startsWith('  - '))!
  assert.equal(JSON.parse(line.slice(4)), key)
})

test('instanceRequest builds the LXD body', () => {
  const spec = parseCreate(body({ plan: 'STARTER-2xCPU-2GB' }))
  const r = instanceRequest(UUID, spec) as Record<string, any>
  assert.equal(r.name, 'up-3f2a9c1e')
  assert.equal(r.type, 'virtual-machine')
  assert.deepEqual(r.source, { type: 'image', mode: 'pull', ...TPL.image })
  assert.equal(r.config['limits.cpu'], '2')
  assert.equal(r.config['limits.memory'], '2048MiB')
  assert.equal(r.config['cloud-init.user-data'], cloudInit('web1.example.com', ['ssh-ed25519 AAA k']))
  assert.equal(r.config['user.upcloud.uuid'], UUID)
  assert.equal(r.config['user.upcloud.title'], 'web')
  assert.equal(r.config['user.upcloud.hostname'], 'web1.example.com')
  assert.equal(r.config['user.upcloud.zone'], ZONE_ID)
  assert.equal(r.config['user.upcloud.plan'], 'STARTER-2xCPU-2GB')
  assert.deepEqual(r.devices.root, { type: 'disk', path: '/', pool: 'default', size: '25GiB' })
  assert.deepEqual(r.devices.eth0, { type: 'nic', network: 'lxdbr0', name: 'eth0' })
})
