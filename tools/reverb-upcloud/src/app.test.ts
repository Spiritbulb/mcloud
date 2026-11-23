import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { createApp } from './app.ts'
import { TEMPLATES } from './catalog.ts'
import type { Lxd } from './lxd.ts'
import type { LxdInstance } from './lxd-types.ts'
import { isManaged } from './map.ts'

const TOKEN = 'test-token-123'
const TEMPLATE = TEMPLATES[0].uuid

type Deferred = { promise: Promise<void>; resolve: () => void; reject: (e: Error) => void }

function deferred(): Deferred {
  let resolve!: () => void
  let reject!: (e: Error) => void
  const promise = new Promise<void>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

class FakeLxd implements Lxd {
  instances: LxdInstance[] = []
  calls: unknown[][] = []
  createGate: Deferred | undefined
  stateGate: Deferred | undefined

  async listManaged(): Promise<LxdInstance[]> {
    return structuredClone(this.instances.filter(isManaged))
  }

  async create(body: object): Promise<void> {
    this.calls.push(['create', body])
    if (this.createGate) await this.createGate.promise
    const b = body as { name: string; config: Record<string, string> }
    this.instances.push({ name: b.name, status: 'Stopped', config: { ...b.config } })
  }

  async setState(name: string, action: 'start' | 'stop' | 'restart', force: boolean, timeout: number): Promise<void> {
    this.calls.push(['setState', name, action, force, timeout])
    if (this.stateGate) await this.stateGate.promise
    const i = this.find(name)
    i.status = action === 'stop' ? 'Stopped' : 'Running'
  }

  async setConfig(name: string, config: Record<string, string>): Promise<void> {
    this.calls.push(['setConfig', name, config])
    Object.assign(this.find(name).config, config)
  }

  async remove(name: string): Promise<void> {
    this.calls.push(['remove', name])
    this.find(name)
    this.instances = this.instances.filter(i => i.name !== name)
  }

  private find(name: string): LxdInstance {
    const i = this.instances.find(x => x.name === name)
    if (!i) throw new Error(`Instance not found: ${name}`)
    return i
  }
}

function managed(uuid: string, status: string, over: Record<string, string> = {}): LxdInstance {
  return {
    name: `up-${uuid.replace(/-/g, '').slice(0, 8)}`,
    status,
    config: {
      'limits.cpu': '1',
      'limits.memory': '1024MiB',
      'user.upcloud.uuid': uuid,
      'user.upcloud.title': 'box',
      'user.upcloud.hostname': 'box.example',
      'user.upcloud.zone': 'nl-ams1',
      'user.upcloud.plan': 'STARTER-1xCPU-1GB',
      ...over,
    },
  }
}

const lxd = new FakeLxd()
const logs: string[] = []
const server = http.createServer(createApp({ lxd, token: TOKEN, maxMemoryMiB: 4096, log: m => logs.push(m) }))
let base = ''

before(async () => {
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/1.3`
})

after(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()))
})

function reset(): void {
  lxd.instances = []
  lxd.calls = []
  lxd.createGate = undefined
  lxd.stateGate = undefined
  logs.length = 0
}

type Res = { status: number; body: any; contentType: string | null }

async function call(method: string, path: string, body?: unknown, auth: string | null = `Bearer ${TOKEN}`): Promise<Res> {
  const headers: Record<string, string> = {}
  if (auth !== null) headers.authorization = auth
  let payload: string | undefined
  if (body !== undefined) {
    headers['content-type'] = 'application/json'
    payload = typeof body === 'string' ? body : JSON.stringify(body)
  }
  const res = await fetch(base + path, { method, headers, body: payload })
  const text = await res.text()
  return { status: res.status, body: text ? JSON.parse(text) : null, contentType: res.headers.get('content-type') }
}

async function waitFor(check: () => boolean | Promise<boolean>): Promise<void> {
  for (let n = 0; n < 200; n++) {
    if (await check()) return
    await new Promise(r => setTimeout(r, 5))
  }
  throw new Error('condition not met')
}

function createBody(over: Record<string, unknown> = {}): unknown {
  return {
    server: {
      title: 'web one',
      hostname: 'web1.example',
      zone: 'nl-ams1',
      plan: 'STARTER-1xCPU-1GB',
      storage_devices: { storage_device: [{ action: 'clone', storage: TEMPLATE, title: 'disk', size: 20 }] },
      login_user: { username: 'root', ssh_keys: { ssh_key: ['ssh-ed25519 AAAA test'] } },
      ...over,
    },
  }
}

async function listed(uuid: string): Promise<any> {
  const res = await call('GET', '/server')
  return res.body.servers.server.find((s: { uuid: string }) => s.uuid === uuid)
}

test('401 without token, with a wrong token, and with a wrong-length token', async () => {
  reset()
  for (const auth of [null, 'Bearer nope-nope-nope', 'Bearer x', `Basic ${TOKEN}`]) {
    const res = await call('GET', '/zone', undefined, auth)
    assert.equal(res.status, 401)
    assert.equal(res.body.error.error_code, 'AUTHENTICATION_FAILED')
    assert.equal(typeof res.body.error.error_message, 'string')
  }
  const res = await call('GET', '/server/whatever', undefined, null)
  assert.equal(res.status, 401)
})

test('catalog shapes', async () => {
  reset()
  const zones = await call('GET', '/zone')
  assert.equal(zones.status, 200)
  assert.match(zones.contentType ?? '', /application\/json/)
  assert.deepEqual(zones.body, { zones: { zone: [{ id: 'nl-ams1', description: 'Reverb test host', public: 'yes' }] } })

  const plans = await call('GET', '/plan')
  assert.equal(plans.status, 200)
  assert.equal(plans.body.plans.plan.length, 6)
  assert.equal(plans.body.plans.plan[0].name, 'STARTER-1xCPU-1GB')

  const templates = await call('GET', '/storage/template')
  assert.equal(templates.status, 200)
  const storages = templates.body.storages.storage
  assert.equal(storages.length, TEMPLATES.length)
  for (const s of storages) {
    assert.equal('image' in s, false)
    assert.deepEqual(Object.keys(s).sort(), ['os', 'state', 'title', 'type', 'uuid', 'zone'])
  }
})

test('unknown route is 404 RESOURCE_NOT_FOUND', async () => {
  reset()
  const res = await call('GET', '/nothing')
  assert.equal(res.status, 404)
  assert.equal(res.body.error.error_code, 'RESOURCE_NOT_FOUND')
  const wrongMethod = await call('PATCH', '/server')
  assert.equal(wrongMethod.status, 404)
})

test('400 on invalid JSON and on an invalid create', async () => {
  reset()
  const bad = await call('POST', '/server', '{"server":')
  assert.equal(bad.status, 400)
  assert.equal(bad.body.error.error_code, 'INVALID_REQUEST')
  const invalid = await call('POST', '/server', createBody({ plan: 'NOPE' }))
  assert.equal(invalid.status, 400)
  assert.equal(invalid.body.error.error_code, 'INVALID_REQUEST')
  const empty = await call('POST', '/server')
  assert.equal(empty.status, 400)
  assert.equal(lxd.calls.length, 0)
})

test('400 on a body over 1 MiB', async () => {
  reset()
  const res = await call('POST', '/server', JSON.stringify({ pad: 'x'.repeat(1024 * 1024 + 10) }))
  assert.equal(res.status, 400)
  assert.equal(res.body.error.error_code, 'INVALID_REQUEST')
})

test('create returns 202 maintenance; pending create is listed as maintenance; then started', async () => {
  reset()
  lxd.createGate = deferred()
  const res = await call('POST', '/server', createBody())
  assert.equal(res.status, 202)
  const created = res.body.server
  assert.equal(created.state, 'maintenance')
  assert.equal(created.title, 'web one')
  assert.equal(created.hostname, 'web1.example')
  assert.equal(created.plan, 'STARTER-1xCPU-1GB')
  assert.equal(created.zone, 'nl-ams1')
  assert.match(created.uuid, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)

  const pend = await listed(created.uuid)
  assert.equal(pend.state, 'maintenance')
  const one = await call('GET', `/server/${created.uuid}`)
  assert.equal(one.status, 200)
  assert.equal(one.body.server.state, 'maintenance')

  // Hold the start so the created-but-not-started instance is visible: still maintenance, listed once.
  lxd.stateGate = deferred()
  lxd.createGate.resolve()
  await waitFor(() => lxd.calls.some(c => c[0] === 'setState'))
  const servers = (await call('GET', '/server')).body.servers.server
  assert.equal(servers.filter((s: { uuid: string }) => s.uuid === created.uuid).length, 1)
  assert.equal((await listed(created.uuid)).state, 'maintenance')

  lxd.stateGate.resolve()
  await waitFor(async () => (await listed(created.uuid)).state === 'started')
  const name = `up-${created.uuid.replace(/-/g, '').slice(0, 8)}`
  const createCall = lxd.calls.find(c => c[0] === 'create')![1] as { name: string; config: Record<string, string> }
  assert.equal(createCall.name, name)
  assert.equal(createCall.config['user.upcloud.uuid'], created.uuid)
  assert.deepEqual(lxd.calls.find(c => c[0] === 'setState'), ['setState', name, 'start', false, 60])
  assert.deepEqual(logs, [])
})

test('failed create shows error and can be deleted', async () => {
  reset()
  lxd.createGate = deferred()
  const res = await call('POST', '/server', createBody())
  const uuid = res.body.server.uuid
  lxd.createGate.reject(new Error('image pull failed'))
  await waitFor(async () => (await listed(uuid))?.state === 'error')
  assert.equal(logs.length, 1)
  assert.match(logs[0], /image pull failed/)

  const del = await call('DELETE', `/server/${uuid}?storages=1&backups=delete`)
  assert.equal(del.status, 204)
  assert.equal(del.body, null)
  assert.equal(await listed(uuid), undefined)
  assert.equal((await call('GET', `/server/${uuid}`)).status, 404)
  assert.equal(lxd.calls.some(c => c[0] === 'remove'), false)
})

test('failed start after create: delete removes the stopped instance', async () => {
  reset()
  lxd.createGate = deferred()
  const res = await call('POST', '/server', createBody())
  const uuid = res.body.server.uuid
  const orig = lxd.setState
  lxd.setState = async () => { throw new Error('start failed') }
  try {
    lxd.createGate.resolve()
    await waitFor(() => logs.length > 0)
  } finally {
    lxd.setState = orig
  }
  assert.equal((await listed(uuid)).state, 'stopped')
  const del = await call('DELETE', `/server/${uuid}`)
  assert.equal(del.status, 204)
  assert.equal(lxd.instances.length, 0)
  assert.equal(await listed(uuid), undefined)
})

test('capacity 409', async () => {
  reset()
  lxd.instances.push(managed('11111111-0000-4000-8000-000000000001', 'Running', { 'limits.memory': '3072MiB' }))
  const res = await call('POST', '/server', createBody({ plan: 'STARTER-1xCPU-2GB' }))
  assert.equal(res.status, 409)
  assert.equal(res.body.error.error_code, 'INSUFFICIENT_RESOURCES')
  assert.equal(lxd.calls.length, 0)
})

test('racing creates cannot both pass the cap', async () => {
  reset()
  lxd.createGate = deferred()
  lxd.instances.push(managed('11111111-0000-4000-8000-000000000001', 'Running', { 'limits.memory': '2048MiB' }))
  const results = await Promise.all([
    call('POST', '/server', createBody({ plan: 'STARTER-1xCPU-2GB' })),
    call('POST', '/server', createBody({ plan: 'STARTER-1xCPU-2GB' })),
  ])
  assert.deepEqual(results.map(r => r.status).sort(), [202, 409])
  lxd.createGate.resolve()
  const uuid = results.find(r => r.status === 202)!.body.server.uuid
  await waitFor(async () => (await listed(uuid)).state === 'started')
})

test('stop returns maintenance and calls setState; hard → force', async () => {
  reset()
  const uuid = '22222222-0000-4000-8000-000000000002'
  lxd.instances.push(managed(uuid, 'Running'))
  lxd.stateGate = deferred()
  const res = await call('POST', `/server/${uuid}/stop`, { stop_server: { stop_type: 'soft', timeout: 60 } })
  assert.equal(res.status, 200)
  assert.equal(res.body.server.state, 'maintenance')
  assert.deepEqual(lxd.calls, [['setState', 'up-22222222', 'stop', false, 60]])
  assert.equal((await listed(uuid)).state, 'maintenance')

  // busy → actions and delete are refused
  const again = await call('POST', `/server/${uuid}/start`)
  assert.equal(again.status, 409)
  assert.equal(again.body.error.error_code, 'SERVER_STATE_ILLEGAL')
  assert.equal((await call('DELETE', `/server/${uuid}`)).status, 409)

  lxd.stateGate.resolve()
  await waitFor(async () => (await listed(uuid)).state === 'stopped')

  lxd.stateGate = undefined
  lxd.calls = []
  lxd.instances[0].status = 'Running'
  const hard = await call('POST', `/server/${uuid}/stop`, { stop_server: { stop_type: 'hard', timeout: 30 } })
  assert.equal(hard.status, 200)
  assert.deepEqual(lxd.calls[0], ['setState', 'up-22222222', 'stop', true, 30])
  await waitFor(async () => (await listed(uuid)).state === 'stopped')

  lxd.calls = []
  const restart = await call('POST', `/server/${uuid}/restart`, { restart_server: { stop_type: 'hard', timeout: 60 } })
  assert.equal(restart.status, 200)
  assert.deepEqual(lxd.calls[0], ['setState', 'up-22222222', 'restart', true, 60])
  await waitFor(async () => (await listed(uuid)).state === 'started')

  lxd.calls = []
  lxd.instances[0].status = 'Stopped'
  const start = await call('POST', `/server/${uuid}/start`)
  assert.equal(start.status, 200)
  assert.deepEqual(lxd.calls[0], ['setState', 'up-22222222', 'start', false, 60])
  await waitFor(async () => (await listed(uuid)).state === 'started')
})

test('failed action is logged and clears busy', async () => {
  reset()
  const uuid = '33333333-0000-4000-8000-000000000003'
  lxd.instances.push(managed(uuid, 'Running'))
  lxd.stateGate = deferred()
  await call('POST', `/server/${uuid}/stop`)
  lxd.stateGate.reject(new Error('stop timed out'))
  await waitFor(() => logs.length > 0)
  assert.match(logs[0], /stop timed out/)
  assert.equal((await listed(uuid)).state, 'started')
})

test('actions on a pending server are 409', async () => {
  reset()
  lxd.createGate = deferred()
  const uuid = (await call('POST', '/server', createBody())).body.server.uuid
  for (const action of ['start', 'stop', 'restart']) {
    const res = await call('POST', `/server/${uuid}/${action}`)
    assert.equal(res.status, 409)
    assert.equal(res.body.error.error_code, 'SERVER_STATE_ILLEGAL')
  }
  const rename = await call('PUT', `/server/${uuid}`, { server: { title: 'x' } })
  assert.equal(rename.status, 409)
  lxd.createGate.resolve()
  await waitFor(async () => (await listed(uuid)).state === 'started')
})

test('rename updates title', async () => {
  reset()
  const uuid = '44444444-0000-4000-8000-000000000004'
  lxd.instances.push(managed(uuid, 'Running'))
  const res = await call('PUT', `/server/${uuid}`, { server: { title: '  new name ' } })
  assert.equal(res.status, 200)
  assert.equal(res.body.server.title, 'new name')
  assert.deepEqual(lxd.calls, [['setConfig', 'up-44444444', { 'user.upcloud.title': 'new name' }]])
  assert.equal((await listed(uuid)).title, 'new name')

  for (const body of [{ server: { title: '' } }, { server: {} }, {}]) {
    const bad = await call('PUT', `/server/${uuid}`, body)
    assert.equal(bad.status, 400)
    assert.equal(bad.body.error.error_code, 'INVALID_REQUEST')
  }
})

test('delete while maintenance is 409', async () => {
  reset()
  lxd.createGate = deferred()
  const uuid = (await call('POST', '/server', createBody())).body.server.uuid
  const res = await call('DELETE', `/server/${uuid}`)
  assert.equal(res.status, 409)
  assert.equal(res.body.error.error_code, 'SERVER_STATE_ILLEGAL')

  const starting = '55555555-0000-4000-8000-000000000005'
  lxd.instances.push(managed(starting, 'Starting'))
  assert.equal((await call('DELETE', `/server/${starting}`)).status, 409)

  lxd.createGate.resolve()
  await waitFor(async () => (await listed(uuid)).state === 'started')
  assert.equal(lxd.calls.some(c => c[0] === 'remove'), false)
})

test('delete while Running is 409; when Stopped → 204 and remove called', async () => {
  reset()
  const uuid = '66666666-0000-4000-8000-000000000006'
  lxd.instances.push(managed(uuid, 'Running'))
  const running = await call('DELETE', `/server/${uuid}`)
  assert.equal(running.status, 409)
  assert.equal(running.body.error.error_code, 'SERVER_STATE_ILLEGAL')
  assert.equal(lxd.calls.length, 0)

  lxd.instances[0].status = 'Stopped'
  const del = await call('DELETE', `/server/${uuid}?storages=1&backups=delete`)
  assert.equal(del.status, 204)
  assert.equal(del.body, null)
  assert.deepEqual(lxd.calls, [['remove', 'up-66666666']])
  assert.equal((await call('GET', `/server/${uuid}`)).status, 404)
})

test('actions on an unmanaged name 404 and it is never returned or touched', async () => {
  reset()
  lxd.instances.push({ name: 'agent-test', status: 'Stopped', config: { 'limits.memory': '1024MiB' } })
  const list = await call('GET', '/server')
  assert.deepEqual(list.body, { servers: { server: [] } })
  const requests: [string, string, unknown?][] = [
    ['GET', '/server/agent-test'],
    ['POST', '/server/agent-test/start'],
    ['POST', '/server/agent-test/stop'],
    ['POST', '/server/agent-test/restart'],
    ['PUT', '/server/agent-test', { server: { title: 'x' } }],
    ['DELETE', '/server/agent-test'],
  ]
  for (const [method, path, body] of requests) {
    const res = await call(method, path, body)
    assert.equal(res.status, 404, `${method} ${path}`)
    assert.equal(res.body.error.error_code, 'SERVER_NOT_FOUND')
  }
  assert.deepEqual(lxd.calls, [])
  assert.deepEqual(lxd.instances, [{ name: 'agent-test', status: 'Stopped', config: { 'limits.memory': '1024MiB' } }])
})

test('LXD error → 500 INTERNAL_ERROR with its message; the process survives', async () => {
  reset()
  const orig = lxd.listManaged
  lxd.listManaged = async () => { throw new Error('socket gone') }
  try {
    const res = await call('GET', '/server')
    assert.equal(res.status, 500)
    assert.deepEqual(res.body, { error: { error_code: 'INTERNAL_ERROR', error_message: 'socket gone' } })
  } finally {
    lxd.listManaged = orig
  }
  assert.equal((await call('GET', '/server')).status, 200)
})
