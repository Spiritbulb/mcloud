import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { generateKeyPairSync } from 'node:crypto'
import type { AddressInfo } from 'node:net'
import { signAgentRequest } from '@mcloud/agent-protocol/signing'
import { createAuthenticator } from './auth'
import { createAgentHandler } from './http'
import type { AgentDeps, DockerClient } from './types'

const UUID = '00000000-0000-0000-0000-000000000001'
const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const pem = publicKey.export({ type: 'spki', format: 'pem' }).toString()

const stubDocker = (version: Awaited<ReturnType<DockerClient['version']>> | Error): DockerClient => ({
  version: async () => {
    if (version instanceof Error) throw version
    return version
  },
  list: async () => [],
  run: async () => { throw new Error('unused') },
  action: async () => {},
  remove: async () => {},
  logs: async () => [],
})

async function withServer(over: Partial<AgentDeps>, fn: (base: string) => Promise<void>) {
  const deps: AgentDeps = {
    auth: createAuthenticator({ serverUuid: UUID, publicKeys: [pem] }),
    version: '1.2.3',
    startedAt: Date.now() - 5000,
    features: ['stats', 'containers'],
    docker: stubDocker({ running: true, version: '27.0.1' }),
    stats: { snapshot: async () => { throw new Error('unused') } },
    ...over,
  }
  const server = http.createServer(createAgentHandler(deps))
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  try {
    await fn(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)
  } finally {
    await new Promise((r) => server.close(r))
  }
}

const json = async (res: Response): Promise<any> => await res.json()

const signedFetch = (base: string, path: string, init: { method?: string; body?: string } = {}) => {
  const method = init.method ?? 'GET'
  const body = init.body ?? ''
  const headers = signAgentRequest(privateKey, { serverUuid: UUID, method, path, body })
  return fetch(base + path, { method, headers, body: body || undefined })
}

test('auth null: every path is 401 unauthorized', async () => {
  await withServer({ auth: null }, async (base) => {
    for (const p of ['/v1/health', '/v1/nope']) {
      const res = await fetch(base + p)
      assert.equal(res.status, 401)
      assert.equal((await json(res)).error.code, 'unauthorized')
    }
  })
})

test('unsigned and badly signed requests get the same 401', async () => {
  await withServer({}, async (base) => {
    const a = await fetch(base + '/v1/health')
    const headers = signAgentRequest(privateKey, { serverUuid: UUID, method: 'GET', path: '/v1/apps', body: '' })
    const b = await fetch(base + '/v1/health', { headers })
    assert.equal(a.status, 401)
    assert.equal(b.status, 401)
    assert.equal(await a.text(), await b.text())
  })
})

test('body over 1 MB is 400 invalid before the signature is checked', async () => {
  await withServer({}, async (base) => {
    const res = await fetch(base + '/v1/containers', { method: 'POST', body: 'x'.repeat(1024 * 1024 + 1) })
    assert.equal(res.status, 400)
    assert.equal((await json(res)).error.code, 'invalid')
  })
})

test('a signed chunked body over 1 MB is still 400 invalid', async () => {
  await withServer({}, async (base) => {
    const body = 'x'.repeat(1024 * 1024 + 1)
    const headers = signAgentRequest(privateKey, { serverUuid: UUID, method: 'POST', path: '/v1/containers', body })
    const stream = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(body)); c.close() } })
    const res = await fetch(base + '/v1/containers', { method: 'POST', headers, body: stream, duplex: 'half' } as RequestInit)
    assert.equal(res.status, 400)
    assert.equal((await json(res)).error.code, 'invalid')
  })
})

/**
 * Sends the headers of a request that declares a body, writes only a little of it and never ends.
 * Resolves with the response, which can only arrive if the agent answered without reading the body.
 */
function partialRequest(base: string, headers: Record<string, string>, declared: number): Promise<{ status: number; text: string }> {
  const url = new URL(base)
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: url.hostname,
      port: url.port,
      method: 'POST',
      path: '/v1/containers',
      headers: { ...headers, 'content-length': String(declared) },
    }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (c: Buffer) => chunks.push(c))
      res.on('end', () => {
        req.destroy()
        resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8') })
      })
    })
    req.on('error', reject)
    req.write('x'.repeat(1024))
  })
}

test('auth null: a 1 MB body gets 401 without the body being read', async () => {
  await withServer({ auth: null }, async (base) => {
    const reference = await fetch(base + '/v1/health')
    const res = await partialRequest(base, {}, 1024 * 1024)
    assert.equal(res.status, 401)
    assert.equal(res.text, await reference.text())
  })
})

test('a wrong x-mcloud-server gets 401 before the body is read', async () => {
  await withServer({}, async (base) => {
    const reference = await fetch(base + '/v1/health')
    const body = 'x'.repeat(4096)
    const headers = signAgentRequest(privateKey, { serverUuid: '00000000-0000-0000-0000-000000000002', method: 'POST', path: '/v1/containers', body })
    const res = await partialRequest(base, headers, body.length)
    assert.equal(res.status, 401)
    assert.equal(res.text, await reference.text())
  })
})

test('a stale timestamp gets 401 before the body is read', async () => {
  await withServer({}, async (base) => {
    const body = 'x'.repeat(4096)
    const headers = signAgentRequest(privateKey, { serverUuid: UUID, method: 'POST', path: '/v1/containers', body, now: Date.now() - 120_000 })
    const res = await partialRequest(base, headers, body.length)
    assert.equal(res.status, 401)
  })
})

test('health reports version, uptime, docker and features', async () => {
  await withServer({}, async (base) => {
    const res = await signedFetch(base, '/v1/health')
    assert.equal(res.status, 200)
    const j = await json(res)
    assert.equal(j.version, '1.2.3')
    assert.ok(j.uptimeSeconds >= 5)
    assert.deepEqual(j.docker, { installed: true, running: true, version: '27.0.1' })
    assert.deepEqual(j.features, ['stats', 'containers'])
  })
})

test('health with no docker', async () => {
  await withServer({ docker: stubDocker(null) }, async (base) => {
    const j = await json(await signedFetch(base, '/v1/health'))
    assert.deepEqual(j.docker, { installed: false, running: false })
  })
})

test('health with docker installed but not running', async () => {
  await withServer({ docker: stubDocker({ running: false }) }, async (base) => {
    const j = await json(await signedFetch(base, '/v1/health'))
    assert.deepEqual(j.docker, { installed: true, running: false })
  })
})

test('container routes are wired in: list and delete', async () => {
  await withServer({}, async (base) => {
    const list = await signedFetch(base, '/v1/containers')
    assert.equal(list.status, 200)
    assert.deepEqual(await list.json(), { containers: [] })
    const del = await signedFetch(base, '/v1/containers/web', { method: 'DELETE' })
    assert.equal(del.status, 204)
    assert.equal(await del.text(), '')
    const logs = await signedFetch(base, '/v1/containers/web/logs?tail=5000')
    assert.equal(logs.status, 400)
  })
})

test('apps is empty; domains, firewall and unknown paths are 404', async () => {
  await withServer({}, async (base) => {
    const apps = await signedFetch(base, '/v1/apps')
    assert.deepEqual(await apps.json(), { apps: [] })
    for (const p of ['/v1/domains', '/v1/firewall', '/v1/unknown']) {
      const res = await signedFetch(base, p)
      assert.equal(res.status, 404)
      assert.equal((await json(res)).error.code, 'not_found')
    }
  })
})

test('an unexpected error is a generic 500 without internals', async () => {
  await withServer({ docker: stubDocker(new Error('/var/secret')) }, async (base) => {
    const res = await signedFetch(base, '/v1/health')
    assert.equal(res.status, 500)
    const text = await res.text()
    assert.ok(!text.includes('/var'))
    assert.equal(JSON.parse(text).error.code, 'internal')
  })
})

test('GET /v1/stats returns the sampler snapshot', async () => {
  const stats = {
    cpu: { percent: 12, cores: 2 },
    memory: { usedBytes: 1, totalBytes: 2 },
    disk: { usedBytes: 3, totalBytes: 4 },
    network: { outBytesMonth: 5 },
    history: { cpu: [1, 2], memory: [3, 4] },
  }
  await withServer({ stats: { snapshot: async () => stats } }, async (base) => {
    const res = await signedFetch(base, '/v1/stats')
    assert.equal(res.status, 200)
    assert.deepEqual(await json(res), stats)
  })
})
