// packages/agent-protocol/src/vectors.ts
// Test vectors shared with the Go agent (tools/server-agent). The platform's rules are the source of
// truth: this builds the cases from them, `npm run gen:vectors` writes them to vectors/*.json, and
// both test suites read those files. A rule that changes here without the Go side following fails
// the Go tests. Deterministic: Ed25519 signatures depend only on the key and the message.
import { createPrivateKey, createPublicKey, type KeyObject } from 'node:crypto'
import { canonicalRequest, signAgentRequest, verifyAgentRequest, type AgentAuthHeaders } from './signing'
import { isValidEnvName, validateContainerName, validateHostPort, validateImageRef, validateRunInput } from './validation'
import type { RunContainerInput } from './types'
import { HEARTBEAT_VECTOR } from './heartbeat'
import { CONNECT_VECTOR, REPLY_VECTOR } from './relay'
import { signUpdateOffer, updateOfferCanonical, VERSION_CASES } from './update-offer'

const PKCS8_ED25519_PREFIX = '302e020100300506032b657004220420'

function keyFromSeed(firstByte: number): KeyObject {
  const seed = Array.from({ length: 32 }, (_, i) => (firstByte + i).toString(16).padStart(2, '0')).join('')
  return createPrivateKey({ key: Buffer.from(PKCS8_ED25519_PREFIX + seed, 'hex'), format: 'der', type: 'pkcs8' })
}

const KEY = keyFromSeed(1)
const OTHER_KEY = keyFromSeed(0x41)
const UUID = '00aa11bb-2222-4333-8444-555566667777'
const OTHER_UUID = '99aa11bb-2222-4333-8444-555566667777'
const NOW = Date.parse('2026-12-02T09:00:00Z')
const NONCE = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6'

export type SigningCase = {
  name: string
  expectedServerUuid: string
  now: number
  headers: AgentAuthHeaders
  method: string
  path: string
  body: string
  /** The canonical string the headers were signed over, or null when the headers cannot form one. */
  canonical: string | null
  ok: boolean
  reason?: string
}

type Req = { method: string; path: string; body: string }

function signed(name: string, req: Req, opts: { key?: KeyObject; signedAs?: Partial<Req>; at?: number; nonce?: string; server?: string } = {}) {
  const parts = { serverUuid: opts.server ?? UUID, ...req, ...opts.signedAs, now: opts.at ?? NOW, nonce: opts.nonce ?? NONCE }
  const headers = signAgentRequest(opts.key ?? KEY, parts)
  return { name, headers, ...req }
}

function signingCases(): SigningCase[] {
  const get = { method: 'GET', path: '/v1/health', body: '' }
  const post = { method: 'POST', path: '/v1/containers', body: '{"image":"nginx:alpine","ports":[{"host":8080,"container":80}],"env":{}}' }
  const query = { method: 'GET', path: '/v1/containers/web/logs?tail=200', body: '' }
  const raw = [
    signed('valid GET', get),
    signed('valid POST with a body', post),
    signed('path with a query string', query),
    signed('method signed in lower case verifies', get, { signedAs: { method: 'get' } }),
    signed('skew of exactly 60 s is accepted', get, { at: NOW - 60_000 }),
    signed('signed for another server', get, { server: OTHER_UUID }),
    signed('timestamp 61 s in the past', get, { at: NOW - 61_000 }),
    signed('timestamp 61 s in the future', get, { at: NOW + 61_000 }),
    signed('nonce of 15 characters', get, { nonce: 'a'.repeat(15) }),
    signed('nonce of 65 characters', get, { nonce: 'a'.repeat(65) }),
    signed('nonce with a non-alphanumeric character', get, { nonce: 'a'.repeat(31) + '-' }),
    signed('body changed after signing', post, { signedAs: { body: '{"image":"nginx:latest"}' } }),
    signed('path changed after signing', query, { signedAs: { path: '/v1/containers/web/logs?tail=100' } }),
    signed('signed with another key', get, { key: OTHER_KEY }),
  ]
  const cases: SigningCase[] = raw.map((c) => {
    const r = verifyAgentRequest(createPublicKey(KEY), UUID, c.headers, c, NOW)
    return {
      name: c.name,
      expectedServerUuid: UUID,
      now: NOW,
      headers: c.headers,
      method: c.method,
      path: c.path,
      body: c.body,
      canonical: canonicalRequest({
        serverUuid: c.headers['x-mcloud-server'],
        timestamp: Number(c.headers['x-mcloud-timestamp']),
        nonce: c.headers['x-mcloud-nonce'],
        method: c.method,
        path: c.path,
        body: c.body,
      }),
      ok: r.ok,
      ...(r.ok ? {} : { reason: r.reason }),
    }
  })
  const valid = cases[0]
  cases.push({
    ...valid,
    name: 'timestamp that is not a number',
    headers: { ...valid.headers, 'x-mcloud-timestamp': '17e8' },
    canonical: null,
    ok: false,
    reason: 'bad_headers',
  })
  return cases
}

const IMAGE_INPUTS = [
  'nginx', 'nginx:alpine', 'ghcr.io/owner/app:1.2', 'reg.example.com:5000/team/app:v1',
  `nginx@sha256:${'a'.repeat(64)}`, 'library/redis:7.2-alpine', '', '   ', 'NGINX', 'nginx:alpine; rm -rf /',
  '--privileged', 'nginx::1', 'a'.repeat(256), 'my_app/web__x', 'ns/-bad',
]
const NAME_INPUTS = ['web', 'Web-1', 'a', 'a'.repeat(63), 'a'.repeat(64), '-web', '.web', 'web app', 'web/1', '', 'w_e.b-1']
const PORT_INPUTS: unknown[] = [0, 1, 22, 80, 443, 7443, 8080, 65535, 65536, 1.5, -1, '8080']
const ENV_INPUTS = ['A', '_x', 'DATABASE_URL', 'a1', '1A', 'A-B', '', 'A B', 'É']

function run(partial: Partial<RunContainerInput>): RunContainerInput {
  return { image: 'nginx:alpine', ports: [], env: {}, ...partial }
}

const RUN_INPUTS: RunContainerInput[] = [
  run({}),
  run({ image: 'bad image' }),
  run({ name: '-bad' }),
  run({ ports: [{ host: 8080, container: 80 }] }),
  run({ ports: [{ host: 8080, container: 80 }, { host: 8080, container: 81 }] }),
  run({ ports: [{ host: 22, container: 22 }] }),
  run({ ports: [{ host: 8080, container: 0 }] }),
  run({ ports: Array.from({ length: 21 }, (_, i) => ({ host: 9000 + i, container: 80 })) }),
  run({ ports: Array.from({ length: 20 }, (_, i) => ({ host: 9000 + i, container: 80 })) }),
]

function updateVectors() {
  const release = { version: '0.3.0', url: 'https://github.com/Spiritbulb/mcloud/releases/download/server-agent-v0.3.0/mcloud-agent-linux-x64', sha256: 'c'.repeat(64) }
  return {
    publicKeyPem: createPublicKey(KEY).export({ type: 'spki', format: 'pem' }).toString(),
    serverUuid: UUID,
    canonical: updateOfferCanonical(UUID, release),
    offer: signUpdateOffer(KEY, UUID, release),
    versionCases: VERSION_CASES,
  }
}

export function buildVectors() {
  return {
    signing: {
      publicKeyPem: createPublicKey(KEY).export({ type: 'spki', format: 'pem' }).toString(),
      cases: signingCases(),
    },
    heartbeat: HEARTBEAT_VECTOR,
    relay: { connect: CONNECT_VECTOR, reply: REPLY_VECTOR },
    update: updateVectors(),
    validation: {
      imageRef: IMAGE_INPUTS.map((input) => ({ input, error: validateImageRef(input) })),
      containerName: NAME_INPUTS.map((input) => ({ input, error: validateContainerName(input) })),
      hostPort: PORT_INPUTS.map((input) => ({ input, error: validateHostPort(input) })),
      runInput: RUN_INPUTS.map((input) => ({ input, error: validateRunInput(input) })),
      envName: ENV_INPUTS.map((input) => ({ input, valid: isValidEnvName(input) })),
    },
  }
}
