import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { generateKeyPairSync } from 'node:crypto'
import type { AddressInfo } from 'node:net'
import { signAgentRequest } from '@mcloud/agent-protocol/signing'
import { createAgentHandler } from './http'
import { authFromEnrolment, enrolOnce, enrolUntilDone } from './enrol'
import type { AgentDeps } from './types'

const UUID = '00000000-0000-0000-0000-000000000001'
const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const pem = publicKey.export({ type: 'spki', format: 'pem' }).toString()
const TOKEN = 'tok-very-secret-123'
const base = { platformUrl: 'https://platform.example', token: TOKEN, certPem: 'CERT', version: 'dev' }
const reply = (status: number, body: unknown): typeof fetch =>
  (async () => new Response(JSON.stringify(body), { status })) as typeof fetch
const good = { serverUuid: UUID, publicKeys: [pem] }

test('success returns the body and posts to /api/agent/enrol', async () => {
  let seen: { url: string; body: string } | undefined
  const f = (async (url: URL, init: RequestInit) => {
    seen = { url: String(url), body: String(init.body) }
    return new Response(JSON.stringify(good))
  }) as unknown as typeof fetch
  assert.deepEqual(await enrolOnce({ ...base, fetch: f }), good)
  assert.equal(seen?.url, 'https://platform.example/api/agent/enrol')
  assert.deepEqual(JSON.parse(seen!.body), { token: TOKEN, certPem: 'CERT', version: 'dev' })
})

test('refuses a non-https platform URL', async () => {
  await assert.rejects(enrolOnce({ ...base, platformUrl: 'http://platform.example', fetch: reply(200, good) }), /https/)
})

test('rejects malformed responses', async () => {
  const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ type: 'spki', format: 'pem' }).toString()
  for (const body of [
    {},
    { serverUuid: 'nope', publicKeys: [pem] },
    { serverUuid: UUID, publicKeys: [] },
    { serverUuid: UUID, publicKeys: ['not a key'] },
    { serverUuid: UUID, publicKeys: [rsa] },
    { serverUuid: UUID, publicKeys: [5] },
  ]) {
    await assert.rejects(enrolOnce({ ...base, fetch: reply(200, body) }), /malformed/)
  }
})

test('enrolUntilDone retries 401 then 500 with growing sleeps and never logs the token', async () => {
  const answers = [reply(401, { error: TOKEN }), reply(500, {}), reply(200, good)]
  let i = 0
  const f = ((...a: Parameters<typeof fetch>) => answers[i++](...a)) as typeof fetch
  const sleeps: number[] = []
  const logs: string[] = []
  const res = await enrolUntilDone({ ...base, fetch: f, sleep: async (ms) => void sleeps.push(ms), log: (m) => logs.push(m) })
  assert.deepEqual(res, good)
  assert.deepEqual(sleeps, [5000, 10000])
  assert.equal(logs.length, 2)
  assert.ok(logs.some((l) => l.includes('refused the enrolment token')) && logs.some((l) => l.includes('500')))
  assert.ok(logs.every((l) => !l.includes(TOKEN)))
})

test('backoff caps at 5 minutes', async () => {
  let i = 0
  const f = (async () => (++i < 12 ? new Response('{}', { status: 500 }) : new Response(JSON.stringify(good)))) as unknown as typeof fetch
  const sleeps: number[] = []
  await enrolUntilDone({ ...base, fetch: f, sleep: async (ms) => void sleeps.push(ms), log: () => {} })
  assert.equal(Math.max(...sleeps), 300000)
})

test('swapping auth after enrolment: 401 before, signed request accepted after', async () => {
  const deps: AgentDeps = {
    auth: null,
    version: 'dev',
    startedAt: Date.now(),
    features: ['stats', 'containers'],
    docker: { version: async () => null } as unknown as AgentDeps['docker'],
    stats: { snapshot: async () => { throw new Error('unused') } },
  }
  const server = http.createServer(createAgentHandler(deps))
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/health`
  const signed = () => fetch(url, { headers: signAgentRequest(privateKey, { serverUuid: UUID, method: 'GET', path: '/v1/health', body: '' }) })
  try {
    assert.equal((await signed()).status, 401)
    deps.auth = authFromEnrolment(good)
    const res = await signed()
    assert.equal(res.status, 200)
    assert.equal(((await res.json()) as { version: string }).version, 'dev')
  } finally {
    await new Promise((r) => server.close(r))
  }
})

test('enrol POST refuses redirects and has a timeout signal', async () => {
  let init: RequestInit | undefined
  const f = (async (_u: URL, i: RequestInit) => {
    init = i
    return new Response(JSON.stringify(good))
  }) as unknown as typeof fetch
  await enrolOnce({ ...base, fetch: f })
  assert.equal(init?.redirect, 'error')
  assert.ok(init?.signal)
})

test('a redirect error is a retried failure that does not log the token', async () => {
  let i = 0
  const f = (async () => {
    if (++i === 1) throw new TypeError(`redirect mode is set to error ${TOKEN}`)
    return new Response(JSON.stringify(good))
  }) as unknown as typeof fetch
  const logs: string[] = []
  await enrolUntilDone({ ...base, fetch: f, sleep: async () => {}, log: (m) => logs.push(m) })
  assert.equal(logs.length, 1)
  assert.ok(!logs[0].includes(TOKEN))
})

test('401 explains the token problem and a changed token is used next attempt', async () => {
  const tokens: string[] = []
  const f = (async (_u: URL, init: RequestInit) => {
    const t = JSON.parse(String(init.body)).token
    tokens.push(t)
    return t === 'fresh-token' ? new Response(JSON.stringify(good)) : new Response('{}', { status: 401 })
  }) as unknown as typeof fetch
  let current = TOKEN
  const logs: string[] = []
  await enrolUntilDone({
    ...base,
    fetch: f,
    readToken: () => current,
    sleep: async () => { current = 'fresh-token' },
    log: (m) => logs.push(m),
  })
  assert.deepEqual(tokens, [TOKEN, 'fresh-token'])
  assert.match(logs[0], /refused the enrolment token \(already used or expired\).*config\.json/)
  assert.ok(logs.every((l) => !l.includes(TOKEN)))
})
