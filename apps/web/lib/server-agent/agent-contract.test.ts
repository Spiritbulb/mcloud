// The platform's real client against the real Go agent (tools/server-agent/cmd/contract-agent): the
// same relay client, request pipeline, routes and certificate code as the release build, with an
// in-memory Docker behind it. The agent dials relay-standin.ts, which checks its connect signature
// against the agent's own certificate; the client verifies every reply against that certificate, as
// in production.
// Needs the binary: `go build -o bin/contract-agent ./cmd/contract-agent` in tools/server-agent, or
// MCLOUD_CONTRACT_AGENT pointing at one. Without it the tests skip and say why.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { generateKeyPairSync, randomUUID } from 'node:crypto'
import { parseRelayReply, verifyReply } from '@mcloud/agent-protocol/relay'
import { createAgentApi } from './agent-api.ts'
import type { AgentTarget } from './agent-transport.ts'
import { signAgentRequest } from './agent-signing.ts'
import { startRelayStandin } from './relay-standin.ts'
import { AgentError } from './types.ts'

const UUID = '00aa11bb-2222-4333-8444-555566667777'
const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const other = generateKeyPairSync('ed25519')

const binary = process.env.MCLOUD_CONTRACT_AGENT
  ?? path.resolve(import.meta.dirname, '../../../../tools/server-agent/bin/contract-agent')
// CI sets MCLOUD_CONTRACT_AGENT: a missing binary there is a failure, never a silent skip.
if (process.env.MCLOUD_CONTRACT_AGENT && !existsSync(binary)) throw new Error(`MCLOUD_CONTRACT_AGENT=${binary} does not exist`)
const skip = existsSync(binary) ? false : `contract agent not built (${binary}); see the header of this file`

async function startAgent(): Promise<AgentTarget> {
  const dir = mkdtempSync(path.join(tmpdir(), 'contract-agent-'))
  const keyFile = path.join(dir, 'platform.pub')
  writeFileSync(keyFile, publicKey.export({ type: 'spki', format: 'pem' }).toString())
  const certFile = path.join(dir, 'tls.crt')
  // The agent writes its certificate before it dials; the stand-in reads it at connect time.
  const secret = 'contract-relay-secret'
  const relay = await startRelayStandin({ secret, certPemFor: (id) => (id === UUID && existsSync(certFile) ? readFileSync(certFile, 'utf8') : null) })
  const child = spawn(binary, ['--server-uuid', UUID, '--public-key-file', keyFile, '--dir', dir, '--relay-url', relay.url], { stdio: ['ignore', 'inherit', 'inherit'] })
  const exited = new Promise<never>((_, reject) => child.on('exit', (code) => reject(new Error(`contract agent exited with ${code}`))))
  exited.catch(() => {})
  after(async () => {
    child.kill()
    await relay.close()
    rmSync(dir, { recursive: true, force: true })
  })
  await Promise.race([relay.waitForAgent(UUID, 10_000), exited])
  return { relayUrl: relay.url, relaySecret: secret, certPem: readFileSync(certFile, 'utf8') }
}

const target: AgentTarget | null = skip ? null : await startAgent()
const api = () => createAgentApi(target!, { serverUuid: UUID, key: privateKey })

async function codeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p
  } catch (e) {
    assert.ok(e instanceof AgentError, String(e))
    return e.code
  }
  assert.fail('expected a rejection')
}

test('health reports the agent features through the relay', { skip }, async () => {
  const h = await api().health()
  assert.deepEqual(h.features, ['stats', 'containers'])
  assert.equal(h.docker.running, true)
  assert.equal(h.version, 'contract')
})

test('stats has the contract shape', { skip }, async () => {
  const s = await api().stats()
  assert.deepEqual(s, {
    cpu: { percent: 12, cores: 4 },
    memory: { usedBytes: 1024, totalBytes: 4096 },
    disk: { usedBytes: 2048, totalBytes: 8192 },
    network: { outBytesMonth: 777 },
    history: { cpu: [1, 2], memory: [3, 4] },
  })
})

test('run, list, stop, logs and remove go through the agent routes', { skip }, async () => {
  const a = api()
  const c = await a.runContainer({ image: 'nginx:1', name: 'web1', ports: [{ host: 8080, container: 80 }], env: { A: 'b' } })
  assert.equal(c.name, 'web1')
  assert.deepEqual(c.ports, [{ host: 8080, container: 80, protocol: 'tcp' }])
  assert.ok((await a.listContainers()).some((x) => x.name === 'web1'))
  await a.containerAction('web1', 'stop')
  assert.equal((await a.listContainers()).find((x) => x.name === 'web1')?.state, 'exited')
  await a.containerAction('web1', 'start')
  await a.containerAction('web1', 'restart')
  assert.deepEqual(await a.containerLogs('web1', 10), ['started web1'])
  await a.containerAction('web1', 'remove')
  assert.ok(!(await a.listContainers()).some((x) => x.name === 'web1'))
})

test('the agent refuses host port 80 as invalid and a taken port as a conflict', { skip }, async () => {
  const a = api()
  assert.equal(await codeOf(a.runContainer({ image: 'nginx:1', name: 'web2', ports: [{ host: 80, container: 80 }], env: {} })), 'invalid')
  await a.runContainer({ image: 'nginx:1', name: 'web3', ports: [{ host: 9090, container: 80 }], env: {} })
  const err = await a.runContainer({ image: 'redis:7', name: 'web4', ports: [{ host: 9090, container: 6379 }], env: {} }).catch((e) => e)
  assert.ok(err instanceof AgentError)
  assert.equal(err.code, 'conflict')
  assert.equal(err.message, 'Port 9090 is already used by "web3".')
  await a.containerAction('web3', 'remove')
})

test('an unknown container is not_found', { skip }, async () => {
  assert.equal(await codeOf(api().containerAction('nope', 'stop')), 'not_found')
})

// A refused request's reply is signed over no nonce (only a verified nonce is ever signed), so the
// platform cannot tell it from a reply the relay tampered with: it reports the agent as unreachable.
test('a client signing with another key gets no answer it can trust', { skip }, async () => {
  const bad = createAgentApi(target!, { serverUuid: UUID, key: other.privateKey })
  assert.equal(await codeOf(bad.health()), 'unreachable')
})

test('a client for another server never reaches this agent', { skip }, async () => {
  const bad = createAgentApi(target!, { serverUuid: '11aa11bb-2222-4333-8444-555566667777', key: privateKey })
  assert.equal(await codeOf(bad.health()), 'unreachable')
})

test('a request signed for another server gets a 401 signed over no nonce', { skip }, async () => {
  const headers = signAgentRequest(privateKey, { serverUuid: '11aa11bb-2222-4333-8444-555566667777', method: 'GET', path: '/v1/health', body: '' })
  const res = await fetch(`${target!.relayUrl}/v1/servers/${UUID}/request`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-relay-secret': target!.relaySecret },
    body: JSON.stringify({ id: randomUUID(), method: 'GET', path: '/v1/health', headers, body: '', timeoutMs: 5000 }),
  })
  assert.equal(res.status, 200)
  const reply = parseRelayReply(await res.json())
  assert.ok(reply)
  assert.equal(reply.status, 401)
  assert.equal(JSON.parse(Buffer.from(reply.body, 'base64').toString('utf8')).error.code, 'unauthorized')
  assert.ok(verifyReply(target!.certPem, UUID, '', reply), 'the 401 is signed over the empty nonce')
  assert.ok(!verifyReply(target!.certPem, UUID, headers['x-mcloud-nonce'], reply), 'an unverified nonce is never signed')
})

test('an envelope with a nonce header in two cases is refused, signed over no nonce, and not run', { skip }, async () => {
  const a = api()
  const before = await a.listContainers()
  const body = JSON.stringify({ image: 'nginx:1', name: 'dup-nonce', ports: [], env: {} })
  const headers = signAgentRequest(privateKey, { serverUuid: UUID, method: 'POST', path: '/v1/containers', body })
  const other = signAgentRequest(privateKey, { serverUuid: UUID, method: 'GET', path: '/v1/health', body: '' })
  const res = await fetch(`${target!.relayUrl}/v1/servers/${UUID}/request`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-relay-secret': target!.relaySecret },
    body: JSON.stringify({
      id: randomUUID(), method: 'POST', path: '/v1/containers',
      headers: { ...headers, 'X-Mcloud-Nonce': other['x-mcloud-nonce'] },
      body: Buffer.from(body).toString('base64'), timeoutMs: 5000,
    }),
  })
  assert.equal(res.status, 200)
  const reply = parseRelayReply(await res.json())
  assert.ok(reply)
  assert.equal(reply.status, 401)
  assert.ok(verifyReply(target!.certPem, UUID, '', reply), 'signed over the empty nonce')
  assert.ok(!verifyReply(target!.certPem, UUID, other['x-mcloud-nonce'], reply))
  assert.ok(!verifyReply(target!.certPem, UUID, headers['x-mcloud-nonce'], reply))
  assert.deepEqual(await a.listContainers(), before)
})

test('reply of 4 MB arrives whole', { skip }, async () => {
  const lines = await api().containerLogs('big-logs', 10)
  assert.equal(lines.length, 4096)
  assert.equal(lines[0], '0000 ' + 'x'.repeat(995))
  assert.equal(lines[4095], '4095 ' + 'x'.repeat(995))
  assert.ok(lines.reduce((n, l) => n + l.length, 0) >= 4_000_000)
})
