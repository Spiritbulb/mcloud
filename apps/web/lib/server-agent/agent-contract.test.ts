// The platform's real client against the real agent handler (stub Docker and stats behind it).
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { generateKeyPairSync } from 'node:crypto'
import { createAgentHandler } from '@mcloud/server-agent/handler'
import { createAuthenticator } from '@mcloud/server-agent/auth'
import { createAgentApi } from './agent-api.ts'
import { AgentError, type AgentContainer, type AgentStats } from './types.ts'

const UUID = '00aa11bb-2222-4333-8444-555566667777'
const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const other = generateKeyPairSync('ed25519')
const pem = publicKey.export({ type: 'spki', format: 'pem' }).toString()

const STATS: AgentStats = {
  cpu: { percent: 12.5, cores: 4 },
  memory: { usedBytes: 1024, totalBytes: 4096 },
  disk: { usedBytes: 2048, totalBytes: 8192 },
  network: { outBytesMonth: 777 },
  history: { cpu: [1, 2], memory: [3, 4] },
}

// Stateful: the list really changes as the agent's routes call run, action and remove.
const containers: AgentContainer[] = []
const docker = {
  version: async () => ({ running: true, version: '27.0.1' }),
  list: async () => containers.map((c) => ({ ...c })),
  run: async (input: { image: string; name?: string; ports: { host: number; container: number }[] }) => {
    const c: AgentContainer = {
      id: `id-${containers.length + 1}`,
      name: input.name ?? 'unnamed',
      image: input.image,
      state: 'running',
      status: 'Up',
      ports: input.ports.map((p) => ({ ...p, protocol: 'tcp' as const })),
      cpuPercent: 0,
      memoryBytes: 0,
      restartCount: 0,
    }
    containers.push(c)
    return c
  },
  action: async (name: string, action: 'start' | 'stop' | 'restart') => {
    const c = containers.find((x) => x.name === name)
    if (c) c.state = action === 'stop' ? 'exited' : 'running'
  },
  remove: async (name: string) => {
    const i = containers.findIndex((x) => x.name === name)
    if (i >= 0) containers.splice(i, 1)
  },
  logs: async () => [],
}

const server = http.createServer(
  createAgentHandler({
    auth: createAuthenticator({ serverUuid: UUID, publicKeys: [pem] }),
    version: '1.2.3',
    startedAt: Date.now() - 5000,
    features: ['stats', 'containers'],
    docker,
    stats: { snapshot: async () => STATS },
  }),
)
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
const target = { baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }
after(() => server.close())

const api = createAgentApi(target, { serverUuid: UUID, key: privateKey })

async function codeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p
  } catch (e) {
    assert.ok(e instanceof AgentError)
    return e.code
  }
  assert.fail('expected a rejection')
}

test('health reports the agent features', async () => {
  const h = await api.health()
  assert.deepEqual(h.features, ['stats', 'containers'])
  assert.equal(h.docker.running, true)
})

test('stats returns what the agent samples', async () => {
  assert.deepEqual(await api.stats(), STATS)
})

test('run, list, stop and remove go through the agent routes', async () => {
  const c = await api.runContainer({ image: 'nginx:1', name: 'web1', ports: [{ host: 8080, container: 80 }], env: {} })
  assert.equal(c.name, 'web1')
  assert.ok((await api.listContainers()).some((x) => x.name === 'web1'))
  await api.containerAction('web1', 'stop')
  assert.equal((await api.listContainers()).find((x) => x.name === 'web1')?.state, 'exited')
  await api.containerAction('web1', 'remove')
  assert.ok(!(await api.listContainers()).some((x) => x.name === 'web1'))
})

test('the agent refuses host port 80 as invalid', async () => {
  assert.equal(await codeOf(api.runContainer({ image: 'nginx:1', name: 'web2', ports: [{ host: 80, container: 80 }], env: {} })), 'invalid')
  assert.ok(!containers.some((x) => x.name === 'web2'))
})

test('a client signing with another key is unauthorized', async () => {
  const bad = createAgentApi(target, { serverUuid: UUID, key: other.privateKey })
  assert.equal(await codeOf(bad.health()), 'unauthorized')
})
