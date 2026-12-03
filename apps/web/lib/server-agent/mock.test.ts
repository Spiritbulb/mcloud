import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { attentionItems } from './agent-logic.ts'
import { MOCK_RECIPES, createMockAgentApi, resetMockAgents } from './mock.ts'
import { AgentError } from './types.ts'

const UUID = '00aa11bb-2222-4333-8444-555566667777'
beforeEach(() => resetMockAgents())

const code = (p: Promise<unknown>) => p.then(() => 'resolved', (e: unknown) => (e instanceof AgentError ? e.code : 'other'))

test('a fresh mock server has something to show, including things that need attention', async () => {
  const api = createMockAgentApi(UUID)
  const [health, containers, domains] = await Promise.all([api.health(), api.listContainers(), api.listDomains()])
  assert.equal(health.docker.running, true)
  assert.ok(containers.length >= 3)
  const items = attentionItems({ health, containers, domains, now: Date.now(), basePath: '/org/x/servers/y' })
  assert.ok(items.some((i) => i.id === 'restarting-n8n'))
  assert.ok(items.some((i) => i.id === 'https-blog.example.co.ke'))
})

test('state is per server and survives between calls', async () => {
  const a = createMockAgentApi(UUID)
  const b = createMockAgentApi('11111111-2222-4333-8444-555566667777')
  await a.installApp('redis')
  assert.ok((await a.listContainers()).some((c) => c.name === 'redis'))
  assert.ok(!(await b.listContainers()).some((c) => c.name === 'redis'))
  assert.ok((await createMockAgentApi(UUID).listContainers()).some((c) => c.name === 'redis'))
})

test('stats stay within sane ranges and move with what is running', async () => {
  const api = createMockAgentApi(UUID)
  const before = await api.stats()
  assert.ok(before.cpu.percent >= 0 && before.cpu.percent <= 100)
  assert.ok(before.memory.usedBytes < before.memory.totalBytes)
  assert.equal(before.history.cpu.length, 30)
  assert.ok(before.history.cpu.every((v) => v >= 1 && v <= 99))
  for (const c of await api.listContainers()) if (!c.protected) await api.containerAction(c.name, 'stop')
  const after = await api.stats()
  assert.ok(after.memory.usedBytes < before.memory.usedBytes)
})

test('start, stop, restart and remove change the container', async () => {
  const api = createMockAgentApi(UUID)
  await api.containerAction('postgres', 'stop')
  assert.equal((await api.listContainers()).find((c) => c.name === 'postgres')?.state, 'exited')
  await api.containerAction('postgres', 'start')
  assert.equal((await api.listContainers()).find((c) => c.name === 'postgres')?.state, 'running')
  await api.containerAction('n8n', 'restart')
  await api.containerAction('n8n', 'remove')
  assert.ok(!(await api.listContainers()).some((c) => c.name === 'n8n'))
  assert.equal(await code(api.containerAction('n8n', 'stop')), 'not_found')
})

test('a container that still serves a domain cannot be removed', async () => {
  assert.equal(await code(createMockAgentApi(UUID).containerAction('storefront', 'remove')), 'conflict')
})

test('running an image checks names and ports like the real agent', async () => {
  const api = createMockAgentApi(UUID)
  const web = await api.runContainer({ image: 'ghcr.io/acme/web:1', name: 'web', ports: [{ host: 8080, container: 80 }], env: {} })
  assert.equal(web.state, 'running')
  assert.equal(await code(api.runContainer({ image: 'x', name: 'web', ports: [], env: {} })), 'conflict')
  assert.equal(await code(api.runContainer({ image: 'x', ports: [{ host: 8080, container: 80 }], env: {} })), 'conflict')
  assert.equal(await code(api.runContainer({ image: 'x', ports: [{ host: 443, container: 80 }], env: {} })), 'invalid')
  const auto = await api.runContainer({ image: 'ghcr.io/acme/worker:2', ports: [], env: {} })
  assert.match(auto.name, /^worker-\d+$/)
})

test('the catalogue marks what is installed, and installing twice is a conflict', async () => {
  const api = createMockAgentApi(UUID)
  const before = await api.listApps()
  assert.equal(before.length, MOCK_RECIPES.length)
  assert.equal(before.find((a) => a.id === 'postgres')?.installed, true)
  assert.equal(before.find((a) => a.id === 'redis')?.installed, false)
  await api.installApp('redis')
  assert.equal((await api.listApps()).find((a) => a.id === 'redis')?.containerName, 'redis')
  assert.equal(await code(api.installApp('redis')), 'conflict')
  assert.equal(await code(api.installApp('nope')), 'not_found')
})

test('a new domain starts pending and becomes active once DNS is seen', async () => {
  const api = createMockAgentApi(UUID)
  const added = await api.addDomain('flows.example.co.ke', { container: 'n8n', port: 5678 })
  assert.equal(added.dns.status, 'pending')
  assert.equal(added.https.status, 'pending')
  assert.equal((await api.checkDomain('flows.example.co.ke')).dns.status, 'pending')
  const done = await api.checkDomain('flows.example.co.ke')
  assert.equal(done.dns.status, 'ok')
  assert.equal(done.https.status, 'active')
  assert.ok(done.https.expiresAt && Date.parse(done.https.expiresAt) > Date.now())
})

test('domains: duplicates, unknown targets and unknown domains are refused', async () => {
  const api = createMockAgentApi(UUID)
  assert.equal(await code(api.addDomain('shop.example.co.ke', { container: 'storefront', port: 3000 })), 'conflict')
  assert.equal(await code(api.addDomain('new.example.co.ke', { container: 'ghost', port: 1 })), 'not_found')
  assert.equal(await code(api.checkDomain('ghost.example.com')), 'not_found')
  await api.removeDomain('blog.example.co.ke')
  assert.ok(!(await api.listDomains()).some((d) => d.domain === 'blog.example.co.ke'))
  assert.equal(await code(api.removeDomain('blog.example.co.ke')), 'not_found')
})

test('returned objects are copies: editing them does not change the server', async () => {
  const api = createMockAgentApi(UUID)
  const list = await api.listContainers()
  list[0].name = 'tampered'
  assert.ok(!(await api.listContainers()).some((c) => c.name === 'tampered'))
})

test('firewall: add, duplicate, remove, and the agent rule is locked', async () => {
  const api = createMockAgentApi(UUID)
  const rule = await api.addFirewallRule({ port: 5432, protocol: 'tcp', source: '41.80.0.0/16' })
  assert.equal((await api.getFirewall()).rules.at(-1)?.id, rule.id)
  assert.equal((await api.getFirewall()).defaultPolicy, 'deny')
  assert.equal(await code(api.addFirewallRule({ port: 5432, protocol: 'tcp', source: '41.80.0.0/16' })), 'conflict')
  assert.equal(await code(api.addFirewallRule({ port: 7443, protocol: 'tcp', source: 'anywhere' })), 'invalid')
  await api.removeFirewallRule(rule.id)
  assert.equal(await code(api.removeFirewallRule(rule.id)), 'not_found')
  assert.equal(await code(api.removeFirewallRule('r-agent')), 'invalid')
})

test('logs explain a restarting container and respect the tail length', async () => {
  const api = createMockAgentApi(UUID)
  assert.match((await api.containerLogs('n8n', 100)).join('\n'), /N8N_ENCRYPTION_KEY/)
  assert.equal((await api.containerLogs('storefront', 1)).length, 1)
  assert.equal(await code(api.containerLogs('ghost', 10)), 'not_found')
})

console.log('server-agent mock: passed')

test('the mock refuses stop, restart and remove on its protected container, but allows start and logs', async () => {
  const a = createMockAgentApi(UUID)
  const dokploy = (await a.listContainers()).find((c) => c.protected)
  assert.equal(dokploy?.name, 'dokploy')
  for (const action of ['stop', 'restart', 'remove'] as const) {
    await assert.rejects(a.containerAction('dokploy', action), (e: unknown) => e instanceof AgentError && e.status === 409 && e.message === "This container keeps the server running and can't be changed from the panel.")
  }
  await a.containerAction('dokploy', 'start')
  assert.ok((await a.containerLogs('dokploy', 10)).length > 0)
  assert.ok((await a.listContainers()).some((c) => c.name === 'dokploy'))
})
