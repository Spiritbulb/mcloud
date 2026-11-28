import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { canonicalRequest, signAgentRequest, verifyAgentRequest } from './signing.ts'

const UUID = '00aa11bb-2222-4333-8444-555566667777'
const NOW = Date.parse('2026-11-28T09:00:00Z')

const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const REQ = { method: 'POST', path: '/v1/containers?x=1', body: '{"image":"nginx"}' }

function signed(overrides: Partial<Parameters<typeof signAgentRequest>[1]> = {}) {
  return signAgentRequest(privateKey, { serverUuid: UUID, ...REQ, now: NOW, nonce: 'a'.repeat(32), ...overrides })
}

test('a signed request verifies on the agent side', () => {
  assert.deepEqual(verifyAgentRequest(publicKey, UUID, signed(), REQ, NOW), { ok: true })
})

test('the canonical string is stable, so other implementations can match it', () => {
  const s = canonicalRequest({ serverUuid: UUID, timestamp: 1700000000, nonce: 'n'.repeat(16), method: 'get', path: '/v1/health', body: '' })
  assert.equal(s, ['mcloud-agent-v1', UUID, '1700000000', 'n'.repeat(16), 'GET', '/v1/health', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'].join('\n'))
})

test('changing the body, path, method or server breaks the signature', () => {
  const h = signed()
  assert.equal(verifyAgentRequest(publicKey, UUID, h, { ...REQ, body: '{"image":"evil"}' }, NOW).ok, false)
  assert.equal(verifyAgentRequest(publicKey, UUID, h, { ...REQ, path: '/v1/containers?x=2' }, NOW).ok, false)
  assert.equal(verifyAgentRequest(publicKey, UUID, h, { ...REQ, method: 'DELETE' }, NOW).ok, false)
})

test('a request signed for one server is refused by another', () => {
  const other = '99999999-2222-4333-8444-555566667777'
  assert.deepEqual(verifyAgentRequest(publicKey, other, signed(), REQ, NOW), { ok: false, reason: 'wrong_server' })
  // and the header cannot be rewritten to claim the other server: the signature covers it
  assert.deepEqual(verifyAgentRequest(publicKey, other, { ...signed(), 'x-mcloud-server': other }, REQ, NOW), { ok: false, reason: 'bad_signature' })
})

test('old and future requests are refused, a small skew is fine', () => {
  const h = signed()
  assert.equal(verifyAgentRequest(publicKey, UUID, h, REQ, NOW + 30_000).ok, true)
  assert.deepEqual(verifyAgentRequest(publicKey, UUID, h, REQ, NOW + 120_000), { ok: false, reason: 'stale' })
  assert.deepEqual(verifyAgentRequest(publicKey, UUID, h, REQ, NOW - 120_000), { ok: false, reason: 'stale' })
})

test('missing or malformed headers are refused without throwing', () => {
  assert.deepEqual(verifyAgentRequest(publicKey, UUID, {}, REQ, NOW), { ok: false, reason: 'bad_headers' })
  assert.deepEqual(verifyAgentRequest(publicKey, UUID, { ...signed(), 'x-mcloud-nonce': 'short' }, REQ, NOW), { ok: false, reason: 'bad_headers' })
  assert.deepEqual(verifyAgentRequest(publicKey, UUID, { ...signed(), 'x-mcloud-timestamp': 'abc' }, REQ, NOW), { ok: false, reason: 'bad_headers' })
})

test("someone else's key cannot sign for us", () => {
  const evil = generateKeyPairSync('ed25519').privateKey
  const h = signAgentRequest(evil, { serverUuid: UUID, ...REQ, now: NOW, nonce: 'b'.repeat(32) })
  assert.deepEqual(verifyAgentRequest(publicKey, UUID, h, REQ, NOW), { ok: false, reason: 'bad_signature' })
})

test('each signed request gets a fresh nonce by default', () => {
  const a = signAgentRequest(privateKey, { serverUuid: UUID, ...REQ })
  const b = signAgentRequest(privateKey, { serverUuid: UUID, ...REQ })
  assert.notEqual(a['x-mcloud-nonce'], b['x-mcloud-nonce'])
  assert.match(a['x-mcloud-nonce'], /^[a-f0-9]{32}$/)
})
