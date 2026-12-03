import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { HEARTBEAT_VECTOR, heartbeatCanonical, verifyHeartbeat } from './heartbeat.ts'

const V = HEARTBEAT_VECTOR
const NOW = V.timestamp * 1000

test('the canonical string is four lines: protocol, uuid, timestamp, body hash', () => {
  const lines = heartbeatCanonical(V.serverUuid, V.timestamp, V.body).split('\n')
  assert.equal(lines.length, 4)
  assert.equal(lines[0], 'mcloud-agent-heartbeat-v1')
  assert.equal(lines[1], V.serverUuid)
  assert.equal(lines[2], String(V.timestamp))
  assert.match(lines[3], /^[0-9a-f]{64}$/)
  assert.equal(heartbeatCanonical(V.serverUuid, V.timestamp, V.body), V.canonical)
})

test('the fixed vector verifies and yields the server uuid', () => {
  assert.deepEqual(verifyHeartbeat(V.publicKeyPem, { timestamp: String(V.timestamp), signature: V.signature }, V.body, NOW), { ok: true, serverUuid: V.serverUuid, version: '0.2.0', features: [] })
})

test('tampered body, stale or future timestamp, bad headers and another key all fail', () => {
  const h = { timestamp: String(V.timestamp), signature: V.signature }
  assert.equal(verifyHeartbeat(V.publicKeyPem, h, V.body.replace('3600', '3601'), NOW).ok, false)
  assert.equal(verifyHeartbeat(V.publicKeyPem, h, V.body, NOW + 61_000).ok, false)
  assert.equal(verifyHeartbeat(V.publicKeyPem, h, V.body, NOW - 61_000).ok, false)
  assert.equal(verifyHeartbeat(V.publicKeyPem, { ...h, timestamp: 'soon' }, V.body, NOW).ok, false)
  assert.equal(verifyHeartbeat(V.publicKeyPem, { ...h, signature: '' }, V.body, NOW).ok, false)
  const other = generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey.export({ type: 'spki', format: 'pem' }).toString()
  assert.equal(verifyHeartbeat(other, h, V.body, NOW).ok, false)
  assert.equal(verifyHeartbeat('not a key', h, V.body, NOW).ok, false)
})

test('a body that is not a heartbeat object fails even when signed', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const pem = publicKey.export({ type: 'spki', format: 'pem' }).toString()
  for (const body of ['[]', '{"serverUuid":"nope","version":"1"}', 'not json', '{"version":"1"}']) {
    const sig = sign('sha256', Buffer.from(heartbeatCanonical('x', V.timestamp, body)), privateKey).toString('base64url')
    assert.equal(verifyHeartbeat(pem, { timestamp: String(V.timestamp), signature: sig }, body, NOW).ok, false, body)
  }
})

test('a fresh signature over the canonical string verifies', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const sig = sign('sha256', Buffer.from(V.canonical), privateKey).toString('base64url')
  const pem = publicKey.export({ type: 'spki', format: 'pem' }).toString()
  assert.equal(verifyHeartbeat(pem, { timestamp: String(V.timestamp), signature: sig }, V.body, NOW).ok, true)
})
