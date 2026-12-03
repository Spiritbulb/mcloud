import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto'
import WebSocket from 'ws'
import { connectCanonical, replyCanonical, type RelayReply, type RelayRequest } from '@mcloud/agent-protocol/relay'
import { verifyAgentRequest } from './agent-signing.ts'
import { MAX_REQUEST_BODY_BYTES, agentRequest, relayDisconnect, type AgentTarget } from './agent-transport.ts'
import { createAgentApi } from './agent-api.ts'
import { startRelayStandin } from './relay-standin.ts'
import { AgentError } from './types.ts'

const UUID = '00aa11bb-2222-4333-8444-555566667777'
const SECRET = 'test-relay-secret'
const { privateKey, publicKey } = generateKeyPairSync('ed25519') // the platform's signing key
const agentKeys = generateKeyPairSync('ec', { namedCurve: 'P-256' }) // stands in for the agent's TLS key
const agentPem = agentKeys.publicKey.export({ type: 'spki', format: 'pem' }).toString()

type Seen = { method: string; path: string; body: string; verified: boolean }
type Answer = { status: number; body?: string; nonce?: string; unsigned?: boolean; id?: string } | 'silent'
const seen: Seen[] = []
let behaviour: (req: Seen) => Answer = () => ({ status: 200, body: '{}' })

const b64url = (b: Buffer) => b.toString('base64url')
function signReply(key: KeyObject, id: string, nonce: string, status: number, body: Buffer): RelayReply {
  const sig = sign('sha256', Buffer.from(replyCanonical(UUID, nonce, status, body)), key)
  return { id, status, body: body.toString('base64'), signature: b64url(sig) }
}

// A fake agent: dials the relay like the real one, verifies the platform's signature with the
// reference verifier, and answers with a reply signed by the agent key (chunked when large).
function connectAgent(wsUrl: string): Promise<WebSocket> {
  const ts = Math.floor(Date.now() / 1000)
  const signature = b64url(sign('sha256', Buffer.from(connectCanonical(UUID, ts)), agentKeys.privateKey))
  const ws = new WebSocket(wsUrl, {
    headers: { 'x-mcloud-server': UUID, 'x-mcloud-agent-timestamp': String(ts), 'x-mcloud-agent-signature': signature },
  })
  ws.on('message', (data: Buffer) => {
    const frame = JSON.parse(data.toString('utf8'))
    if (frame.type !== 'request') return
    const r = frame.request as RelayRequest
    const body = Buffer.from(r.body, 'base64').toString('utf8')
    const h = r.headers
    const verdict = verifyAgentRequest(
      publicKey,
      UUID,
      { 'x-mcloud-server': h['x-mcloud-server'], 'x-mcloud-timestamp': h['x-mcloud-timestamp'], 'x-mcloud-nonce': h['x-mcloud-nonce'], 'x-mcloud-signature': h['x-mcloud-signature'] },
      { method: r.method, path: r.path, body },
    )
    const rec: Seen = { method: r.method, path: r.path, body, verified: verdict.ok }
    seen.push(rec)
    const answer: Answer = verdict.ok
      ? behaviour(rec)
      : { status: 401, body: JSON.stringify({ error: { code: 'unauthorized', message: 'bad signature' } }) }
    if (answer === 'silent') return
    const reply = signReply(agentKeys.privateKey, answer.id ?? r.id, answer.nonce ?? h['x-mcloud-nonce'], answer.status, Buffer.from(answer.body ?? ''))
    if (answer.unsigned) reply.signature = ''
    const text = JSON.stringify({ type: 'reply', reply })
    if (text.length <= 512 * 1024) return void ws.send(text)
    const raw = Buffer.from(JSON.stringify(reply))
    const size = 384 * 1024
    for (let seq = 0, off = 0; off < raw.length; seq++, off += size) {
      ws.send(JSON.stringify({ type: 'chunk', id: r.id, seq, last: off + size >= raw.length, data: raw.subarray(off, off + size).toString('base64') }))
    }
  })
  return new Promise((resolve, reject) => {
    ws.once('open', () => resolve(ws))
    ws.once('error', reject)
  })
}

const relay = await startRelayStandin({ secret: SECRET, certPemFor: (id) => (id === UUID ? agentPem : null) })
const bigRelay = await startRelayStandin({ secret: SECRET, certPemFor: () => agentPem, maxReplyBytes: 64 * 1024 * 1024 })
const sockets = [await connectAgent(relay.wsUrl), await connectAgent(bigRelay.wsUrl)]
await Promise.all([relay.waitForAgent(UUID), bigRelay.waitForAgent(UUID)])
after(async () => {
  for (const s of sockets) s.terminate()
  await relay.close()
  await bigRelay.close()
})

const target: AgentTarget = { relayUrl: relay.url, relaySecret: SECRET, certPem: agentPem }
const ctx = { serverUuid: UUID, key: privateKey }
const ok = (v: unknown): Answer => ({ status: 200, body: JSON.stringify(v) })
const isErr = (code: string) => (e: unknown) => e instanceof AgentError && e.code === code

test('GET health round-trips through the relay', async () => {
  behaviour = () => ok({ version: '1', uptimeSeconds: 1, docker: { installed: false, running: false } })
  assert.equal((await createAgentApi(target, ctx).health()).version, '1')
  const last = seen.at(-1)!
  assert.equal(last.verified, true)
  assert.equal(last.method, 'GET')
  assert.equal(last.path, '/v1/health')
})

test('POST bodies are sent and covered by the signature', async () => {
  behaviour = () => ok({ domain: { domain: 'shop.example.co.ke' } })
  await createAgentApi(target, ctx).addDomain('shop.example.co.ke', { container: 'app', port: 3000 })
  const last = seen.at(-1)!
  assert.equal(last.verified, true)
  assert.deepEqual(JSON.parse(last.body), { domain: 'shop.example.co.ke', target: { container: 'app', port: 3000 } })
})

test('each operation maps to the documented route', async () => {
  behaviour = () => ok({ container: {}, rule: {}, domain: {}, lines: [], containers: [], apps: [], domains: [] })
  const api = createAgentApi(target, ctx)
  const calls: [() => Promise<unknown>, string, string][] = [
    [() => api.containerAction('my app', 'restart'), 'POST', '/v1/containers/my%20app/restart'],
    [() => api.containerAction('app', 'remove'), 'DELETE', '/v1/containers/app'],
    [() => api.containerLogs('app', 50.9), 'GET', '/v1/containers/app/logs?tail=50'],
    [() => api.installApp('postgres'), 'POST', '/v1/apps/postgres/install'],
    [() => api.checkDomain('a.example.com'), 'POST', '/v1/domains/a.example.com/check'],
    [() => api.removeFirewallRule('r/1'), 'DELETE', '/v1/firewall/rules/r%2F1'],
  ]
  for (const [call, method, path] of calls) {
    await call()
    const last = seen.at(-1)!
    assert.equal(`${last.method} ${last.path}`, `${method} ${path}`)
    assert.equal(last.verified, true, path)
  }
})

test('an error body maps to AgentError code and message', async () => {
  behaviour = () => ({ status: 409, body: JSON.stringify({ error: { code: 'conflict', message: 'Port 8080 is already used by "web".' } }) })
  await assert.rejects(createAgentApi(target, ctx).runContainer({ image: 'nginx', ports: [], env: {} }), (e: unknown) => {
    assert.ok(e instanceof AgentError)
    assert.equal(e.code, 'conflict')
    assert.equal(e.status, 409)
    assert.equal(e.message, 'Port 8080 is already used by "web".')
    return true
  })
})

test('an error with no usable body still gets a sensible code and message', async () => {
  behaviour = () => ({ status: 404 })
  await assert.rejects(agentRequest(target, ctx, 'GET', '/v1/nope'), (e: unknown) => e instanceof AgentError && e.code === 'not_found' && /not found/i.test(e.message))
  behaviour = () => ({ status: 502, body: '<html>bad gateway</html>' })
  await assert.rejects(agentRequest(target, ctx, 'GET', '/v1/x'), isErr('internal'))
})

test('an unknown error code from the agent is not trusted; the message is capped', async () => {
  behaviour = () => ({ status: 500, body: JSON.stringify({ error: { code: 'run_arbitrary_thing', message: 'x'.repeat(1000) } }) })
  await assert.rejects(agentRequest(target, ctx, 'GET', '/v1/x'), (e: unknown) => e instanceof AgentError && e.code === 'internal' && e.message.length === 300)
})

test('the agent rejecting our signature surfaces as unauthorized', async () => {
  const other = generateKeyPairSync('ed25519').privateKey
  behaviour = () => ok({})
  await assert.rejects(agentRequest(target, { serverUuid: UUID, key: other }, 'GET', '/v1/health'), isErr('unauthorized'))
})

test('rejects a reply signed for another nonce', async () => {
  behaviour = () => ({ status: 200, body: '{}', nonce: 'a'.repeat(32) })
  await assert.rejects(agentRequest(target, ctx, 'GET', '/v1/health'), isErr('unreachable'))
})

test('rejects an unsigned reply', async () => {
  behaviour = () => ({ status: 200, body: '{}', unsigned: true })
  await assert.rejects(agentRequest(target, ctx, 'GET', '/v1/health'), isErr('unreachable'))
})

test('rejects a reply signed by a different key', async () => {
  behaviour = () => ok({})
  const other = generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey.export({ type: 'spki', format: 'pem' }).toString()
  await assert.rejects(agentRequest({ ...target, certPem: other }, ctx, 'GET', '/v1/health'), isErr('unreachable'))
})

test('rejects a reply whose id is not the request id', async () => {
  const stub = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ id: 'someone-elses-request', status: 200, body: '', signature: 'x' }))
  })
  await new Promise<void>((r) => stub.listen(0, '127.0.0.1', r))
  try {
    await assert.rejects(agentRequest({ ...target, relayUrl: `http://127.0.0.1:${(stub.address() as AddressInfo).port}` }, ctx, 'GET', '/v1/health'), isErr('unreachable'))
  } finally {
    stub.close()
  }
})

test('a slow agent times out (504 from the relay)', async () => {
  behaviour = () => 'silent'
  await assert.rejects(agentRequest(target, ctx, 'GET', '/v1/health', { timeoutMs: 100 }), isErr('timeout'))
})

test('health takes a shorter timeout for pages that wait on it', async () => {
  behaviour = () => 'silent'
  const started = Date.now()
  await assert.rejects(createAgentApi(target, ctx).health({ timeoutMs: 100 }), isErr('timeout'))
  assert.ok(Date.now() - started < 5000)
})

test('503 from the relay (no agent connected) is unreachable', async () => {
  const empty = await startRelayStandin({ secret: SECRET, certPemFor: () => agentPem })
  try {
    await assert.rejects(agentRequest({ ...target, relayUrl: empty.url }, ctx, 'GET', '/v1/health'), isErr('unreachable'))
  } finally {
    await empty.close()
  }
})

test('504 from the relay is timeout', async () => {
  const stub = http.createServer((_req, res) => { res.writeHead(504, { 'content-type': 'application/json' }); res.end('{"code":"timeout"}') })
  await new Promise<void>((r) => stub.listen(0, '127.0.0.1', r))
  try {
    await assert.rejects(agentRequest({ ...target, relayUrl: `http://127.0.0.1:${(stub.address() as AddressInfo).port}` }, ctx, 'GET', '/v1/health'), isErr('timeout'))
  } finally {
    stub.close()
  }
})

test('a wrong relay secret is a platform misconfiguration, not the customer\'s problem', async () => {
  await assert.rejects(agentRequest({ ...target, relaySecret: 'nope' }, ctx, 'GET', '/v1/health'), isErr('not_configured'))
})

test('any other relay failure is unreachable', async () => {
  const stub = http.createServer((_req, res) => { res.writeHead(502, { 'content-type': 'application/json' }); res.end('{"code":"bad_reply"}') })
  await new Promise<void>((r) => stub.listen(0, '127.0.0.1', r))
  try {
    await assert.rejects(agentRequest({ ...target, relayUrl: `http://127.0.0.1:${(stub.address() as AddressInfo).port}` }, ctx, 'GET', '/v1/health'), isErr('unreachable'))
  } finally {
    stub.close()
  }
})

test('a relay that is down reads as unreachable, not as a crash', async () => {
  const dead = http.createServer()
  await new Promise<void>((r) => dead.listen(0, '127.0.0.1', r))
  const port = (dead.address() as AddressInfo).port
  await new Promise<void>((r) => dead.close(() => r()))
  await assert.rejects(agentRequest({ ...target, relayUrl: `http://127.0.0.1:${port}` }, ctx, 'GET', '/v1/health'), isErr('unreachable'))
})

test('plain http is refused anywhere but loopback', async () => {
  for (const relayUrl of ['http://203.0.113.24:7443', 'http://example.com', 'ftp://127.0.0.1']) {
    await assert.rejects(agentRequest({ ...target, relayUrl }, ctx, 'GET', '/v1/health'), isErr('not_configured'), relayUrl)
  }
  await assert.rejects(agentRequest({ ...target, relayUrl: 'not a url' }, ctx, 'GET', '/v1/health'), isErr('not_configured'))
})

test('an unreadable success reply is an error, not a hang', async () => {
  behaviour = () => ({ status: 200, body: 'not json' })
  await assert.rejects(agentRequest(target, ctx, 'GET', '/v1/health'), isErr('internal'))
})

test('a 204 with no body resolves', async () => {
  behaviour = () => ({ status: 204 })
  assert.equal(await agentRequest(target, ctx, 'POST', '/v1/containers/app/stop'), undefined)
})

test('a large reply arrives intact through chunk frames', async () => {
  const big = 'a'.repeat(1024 * 1024)
  behaviour = () => ok(big)
  assert.equal(await agentRequest<string>(target, ctx, 'GET', '/v1/big'), big)
})

test('reply over 5 MB is refused', async () => {
  behaviour = () => ({ status: 200, body: JSON.stringify('a'.repeat(6 * 1024 * 1024)) })
  // The relay itself refuses it (502 reply_too_large) ...
  await assert.rejects(agentRequest(target, ctx, 'GET', '/v1/big'), isErr('unreachable'))
  // ... and so does the platform, should a relay let one through.
  await assert.rejects(
    agentRequest({ ...target, relayUrl: bigRelay.url }, ctx, 'GET', '/v1/big'),
    (e: unknown) => e instanceof AgentError && e.code === 'internal' && /more data than expected/.test(e.message),
  )
})

console.log('server-agent transport: passed')

test('relayDisconnect posts to the disconnect endpoint with the secret and needs a 204', async () => {
  const got: Array<{ method?: string; url?: string; secret?: string | string[] }> = []
  let status = 204
  const stub = http.createServer((req, res) => {
    got.push({ method: req.method, url: req.url, secret: req.headers['x-relay-secret'] })
    res.writeHead(status)
    res.end(status === 204 ? undefined : '{"code":"unauthorized"}')
  })
  await new Promise<void>((r) => stub.listen(0, '127.0.0.1', r))
  const url = `http://127.0.0.1:${(stub.address() as AddressInfo).port}`
  try {
    await relayDisconnect(url, SECRET, UUID)
    assert.deepEqual(got, [{ method: 'POST', url: `/v1/servers/${UUID}/disconnect`, secret: SECRET }])
    status = 401
    await assert.rejects(relayDisconnect(url, SECRET, UUID))
    await assert.rejects(relayDisconnect('http://example.com', SECRET, UUID))
  } finally {
    stub.close()
  }
})

test('a request body over 512 KB is refused before anything is sent', async () => {
  const before = seen.length
  behaviour = () => ok({})
  const tooBig = { data: 'a'.repeat(MAX_REQUEST_BODY_BYTES) }
  await assert.rejects(agentRequest(target, ctx, 'POST', '/v1/containers', { body: tooBig }), (e: unknown) => {
    assert.ok(e instanceof AgentError && e.code === 'invalid')
    assert.doesNotMatch(e.message, /relay|frame|KB|bytes/i)
    return true
  })
  assert.equal(seen.length, before, 'nothing reached the agent')
  // just under the cap still goes through
  const fits = { data: 'a'.repeat(MAX_REQUEST_BODY_BYTES - 20) }
  await agentRequest(target, ctx, 'POST', '/v1/containers', { body: fits })
  assert.equal(seen.length, before + 1)
})
