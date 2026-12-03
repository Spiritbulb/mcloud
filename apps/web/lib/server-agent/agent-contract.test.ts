// The platform's real client against the real Go agent (tools/server-agent/cmd/contract-agent): the
// same request pipeline, routes and certificate code as the release build, with an in-memory Docker
// behind it. Over HTTPS with the agent's own certificate pinned, as in production.
// Needs the binary: `go build -o bin/contract-agent ./cmd/contract-agent` in tools/server-agent, or
// MCLOUD_CONTRACT_AGENT pointing at one. Without it the tests skip and say why.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { generateKeyPairSync } from 'node:crypto'
import { createAgentApi } from './agent-api.ts'
import type { AgentTarget } from './agent-transport.ts'
import { AgentError } from './types.ts'

const UUID = '00aa11bb-2222-4333-8444-555566667777'
const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const other = generateKeyPairSync('ed25519')

const binary = process.env.MCLOUD_CONTRACT_AGENT
  ?? path.resolve(import.meta.dirname, '../../../../tools/server-agent/bin/contract-agent')
// CI sets MCLOUD_CONTRACT_AGENT: a missing binary there is a failure, never a silent skip.
if (process.env.MCLOUD_CONTRACT_AGENT && !existsSync(binary)) throw new Error(`MCLOUD_CONTRACT_AGENT=${binary} does not exist`)
// The Go agent only dials the relay from Task 6 on; until then the binary cannot be reached through
// relay-standin.ts, so the whole file skips. Task 6 removes DIALS_OUT and wires the agent to the stand-in.
const DIALS_OUT = false
const skip = !DIALS_OUT
  ? 'the contract agent does not dial out to a relay yet (agent-relay Task 6)'
  : existsSync(binary) ? false : `contract agent not built (${binary}); see the header of this file`

async function startAgent() {
  const dir = mkdtempSync(path.join(tmpdir(), 'contract-agent-'))
  const keyFile = path.join(dir, 'platform.pub')
  writeFileSync(keyFile, publicKey.export({ type: 'spki', format: 'pem' }).toString())
  const child = spawn(binary, ['--server-uuid', UUID, '--public-key-file', keyFile, '--dir', dir], { stdio: ['ignore', 'pipe', 'inherit'] })
  const port = await new Promise<number>((resolve, reject) => {
    let out = ''
    child.stdout.on('data', (d: Buffer) => {
      out += d.toString()
      const m = /listening (\d+)/.exec(out)
      if (m) resolve(Number(m[1]))
    })
    child.on('exit', (code) => reject(new Error(`contract agent exited with ${code}`)))
  })
  after(() => {
    child.kill()
    rmSync(dir, { recursive: true, force: true })
  })
  void port
  return { relayUrl: 'http://127.0.0.1:0', relaySecret: 'unused', certPem: readFileSync(path.join(dir, 'tls.crt'), 'utf8') }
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

test('health reports the agent features over a pinned certificate', { skip }, async () => {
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

test('a client signing with another key is unauthorized', { skip }, async () => {
  const bad = createAgentApi(target!, { serverUuid: UUID, key: other.privateKey })
  assert.equal(await codeOf(bad.health()), 'unauthorized')
})

test('a client for another server is unauthorized', { skip }, async () => {
  const bad = createAgentApi(target!, { serverUuid: '11aa11bb-2222-4333-8444-555566667777', key: privateKey })
  assert.equal(await codeOf(bad.health()), 'unauthorized')
})
