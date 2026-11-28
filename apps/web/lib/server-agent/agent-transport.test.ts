import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { generateKeyPairSync } from 'node:crypto'
import { verifyAgentRequest } from './agent-signing.ts'
import { agentRequest, type AgentTarget } from './agent-transport.ts'
import { createAgentApi } from './agent-api.ts'
import { AgentError } from './types.ts'

const UUID = '00aa11bb-2222-4333-8444-555566667777'
const { privateKey, publicKey } = generateKeyPairSync('ed25519')

type Seen = { method: string; path: string; body: string; verified: boolean }
const seen: Seen[] = []
let behaviour: (req: http.IncomingMessage, body: string, res: http.ServerResponse) => void = () => {}

// A fake agent that checks signatures with the reference verifier, like the real one must.
const server = http.createServer((req, res) => {
  const chunks: Buffer[] = []
  req.on('data', (c) => chunks.push(c))
  req.on('end', () => {
    const body = Buffer.concat(chunks).toString('utf8')
    const h = req.headers
    const verdict = verifyAgentRequest(
      publicKey,
      UUID,
      { 'x-mcloud-server': h['x-mcloud-server'] as string, 'x-mcloud-timestamp': h['x-mcloud-timestamp'] as string, 'x-mcloud-nonce': h['x-mcloud-nonce'] as string, 'x-mcloud-signature': h['x-mcloud-signature'] as string },
      { method: req.method ?? '', path: req.url ?? '', body },
    )
    seen.push({ method: req.method ?? '', path: req.url ?? '', body, verified: verdict.ok })
    if (!verdict.ok) {
      res.writeHead(401, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ error: { code: 'unauthorized', message: 'bad signature' } }))
    }
    behaviour(req, body, res)
  })
})

await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
const target: AgentTarget = { baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }
const ctx = { serverUuid: UUID, key: privateKey }
after(() => server.close())

const json = (res: http.ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}

test('a signed GET reaches the agent and the JSON comes back', async () => {
  behaviour = (_req, _body, res) => json(res, 200, { containers: [{ id: 'c1', name: 'app' }] })
  const api = createAgentApi(target, ctx)
  const list = await api.listContainers()
  assert.equal(list[0].name, 'app')
  const last = seen.at(-1)!
  assert.equal(last.verified, true)
  assert.equal(last.method, 'GET')
  assert.equal(last.path, '/v1/containers')
})

test('POST bodies are sent and covered by the signature', async () => {
  behaviour = (_req, _body, res) => json(res, 200, { domain: { domain: 'shop.example.co.ke' } })
  await createAgentApi(target, ctx).addDomain('shop.example.co.ke', { container: 'app', port: 3000 })
  const last = seen.at(-1)!
  assert.equal(last.verified, true)
  assert.deepEqual(JSON.parse(last.body), { domain: 'shop.example.co.ke', target: { container: 'app', port: 3000 } })
})

test('each operation maps to the documented route', async () => {
  behaviour = (_req, _body, res) => json(res, 200, { container: {}, rule: {}, domain: {}, lines: [], containers: [], apps: [], domains: [] })
  const api = createAgentApi(target, ctx)
  const calls: [() => Promise<unknown>, string, string][] = [
    [() => api.containerAction('my app', 'restart'), 'POST', '/v1/containers/my%20app/restart'],
    [() => api.containerAction('app', 'start'), 'POST', '/v1/containers/app/start'],
    [() => api.containerAction('app', 'stop'), 'POST', '/v1/containers/app/stop'],
    [() => api.containerAction('app', 'remove'), 'DELETE', '/v1/containers/app'],
    [() => api.containerLogs('app', 50.9), 'GET', '/v1/containers/app/logs?tail=50'],
    [() => api.installApp('postgres'), 'POST', '/v1/apps/postgres/install'],
    [() => api.listApps(), 'GET', '/v1/apps'],
    [() => api.listDomains(), 'GET', '/v1/domains'],
    [() => api.checkDomain('a.example.com'), 'POST', '/v1/domains/a.example.com/check'],
    [() => api.removeDomain('a.example.com'), 'DELETE', '/v1/domains/a.example.com'],
    [() => api.addFirewallRule({ port: 5432, protocol: 'tcp', source: 'anywhere' }), 'POST', '/v1/firewall/rules'],
    [() => api.removeFirewallRule('r/1'), 'DELETE', '/v1/firewall/rules/r%2F1'],
  ]
  for (const [call, method, path] of calls) {
    await call()
    const last = seen.at(-1)!
    assert.equal(`${last.method} ${last.path}`, `${method} ${path}`)
    assert.equal(last.verified, true, path)
  }
})

test('an agent error body becomes an AgentError with its code and message', async () => {
  behaviour = (_req, _body, res) => json(res, 409, { error: { code: 'conflict', message: 'Port 8080 is already used by "web".' } })
  await assert.rejects(createAgentApi(target, ctx).runContainer({ image: 'nginx', ports: [], env: {} }), (e: unknown) => {
    assert.ok(e instanceof AgentError)
    assert.equal(e.code, 'conflict')
    assert.equal(e.status, 409)
    assert.equal(e.message, 'Port 8080 is already used by "web".')
    return true
  })
})

test('an error with no usable body still gets a sensible code and message', async () => {
  behaviour = (_req, _body, res) => { res.writeHead(404); res.end() }
  await assert.rejects(agentRequest(target, ctx, 'GET', '/v1/nope'), (e: unknown) => e instanceof AgentError && e.code === 'not_found' && /not found/i.test(e.message))
  behaviour = (_req, _body, res) => { res.writeHead(502); res.end('<html>bad gateway</html>') }
  await assert.rejects(agentRequest(target, ctx, 'GET', '/v1/x'), (e: unknown) => e instanceof AgentError && e.code === 'internal')
})

test('an unknown error code from the agent is not trusted; the message is capped', async () => {
  behaviour = (_req, _body, res) => json(res, 500, { error: { code: 'run_arbitrary_thing', message: 'x'.repeat(1000) } })
  await assert.rejects(agentRequest(target, ctx, 'GET', '/v1/x'), (e: unknown) => e instanceof AgentError && e.code === 'internal' && e.message.length === 300)
})

test('the agent rejecting our signature surfaces as unauthorized', async () => {
  const other = generateKeyPairSync('ed25519').privateKey
  behaviour = (_req, _body, res) => json(res, 200, {})
  await assert.rejects(agentRequest(target, { serverUuid: UUID, key: other }, 'GET', '/v1/health'), (e: unknown) => e instanceof AgentError && e.code === 'unauthorized')
})

test('a slow agent times out', async () => {
  behaviour = () => {} // never answers
  await assert.rejects(agentRequest(target, ctx, 'GET', '/v1/health', { timeoutMs: 100 }), (e: unknown) => e instanceof AgentError && e.code === 'timeout')
})

test('health takes a shorter timeout for pages that wait on it', async () => {
  behaviour = () => {} // never answers
  const started = Date.now()
  await assert.rejects(createAgentApi(target, ctx).health({ timeoutMs: 100 }), (e: unknown) => e instanceof AgentError && e.code === 'timeout')
  assert.ok(Date.now() - started < 5000)
  behaviour = (_req, _body, res) => json(res, 200, { version: '1', uptimeSeconds: 1, docker: { installed: false, running: false } })
  assert.equal((await createAgentApi(target, ctx).health()).version, '1')
})

test('a server that is down reads as unreachable, not as a crash', async () => {
  const dead = http.createServer()
  await new Promise<void>((r) => dead.listen(0, '127.0.0.1', r))
  const port = (dead.address() as AddressInfo).port
  await new Promise<void>((r) => dead.close(() => r()))
  await assert.rejects(agentRequest({ baseUrl: `http://127.0.0.1:${port}` }, ctx, 'GET', '/v1/health'), (e: unknown) => e instanceof AgentError && e.code === 'unreachable')
})

test('plain http is refused anywhere but loopback', async () => {
  for (const baseUrl of ['http://203.0.113.24:7443', 'http://example.com', 'ftp://127.0.0.1']) {
    await assert.rejects(agentRequest({ baseUrl }, ctx, 'GET', '/v1/health'), (e: unknown) => e instanceof AgentError && e.code === 'not_configured', baseUrl)
  }
  await assert.rejects(agentRequest({ baseUrl: 'not a url' }, ctx, 'GET', '/v1/health'), (e: unknown) => e instanceof AgentError && e.code === 'not_configured')
})

test('an unreadable success reply is an error, not a hang', async () => {
  behaviour = (_req, _body, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('not json') }
  await assert.rejects(agentRequest(target, ctx, 'GET', '/v1/health'), (e: unknown) => e instanceof AgentError && e.code === 'internal')
})

test('a reply over the size limit is cut off with an error', async () => {
  behaviour = (_req, _body, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('"' + 'a'.repeat(6 * 1024 * 1024) + '"') }
  await assert.rejects(agentRequest(target, ctx, 'GET', '/v1/big'), (e: unknown) => e instanceof AgentError && e.code === 'internal' && /more data than expected/.test(e.message))
})

test('a 204 with no body resolves', async () => {
  behaviour = (_req, _body, res) => { res.writeHead(204); res.end() }
  assert.equal(await agentRequest(target, ctx, 'POST', '/v1/containers/app/stop'), undefined)
})

console.log('server-agent transport: passed')
