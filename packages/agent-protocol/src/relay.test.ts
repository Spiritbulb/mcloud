import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CONNECT_VECTOR, REPLY_VECTOR, connectCanonical, parseRelayReply, parseRelayRequest, replyCanonical, verifyConnect, verifyReply } from './relay.ts'

const C = CONNECT_VECTOR
const R = REPLY_VECTOR
const NOW = C.timestamp * 1000
const headers = { server: C.serverId, timestamp: String(C.timestamp), signature: C.signature }
const reply = { id: 'req-1', status: R.status, body: R.body, signature: R.signature }
const bodyBytes = () => new Uint8Array(Buffer.from(R.body, 'base64'))

test('connectCanonical matches the vector', () => {
  assert.equal(connectCanonical(C.serverId, C.timestamp), 'mcloud-agent-connect-v1\n' + C.serverId + '\n' + C.timestamp)
  assert.equal(connectCanonical(C.serverId, C.timestamp), C.canonical)
})

test('verifyConnect accepts the vector', () => {
  assert.deepEqual(verifyConnect(C.publicKeyPem, headers, NOW), { ok: true, serverId: C.serverId })
})

test('verifyConnect refuses a timestamp 61 s off', () => {
  assert.equal(verifyConnect(C.publicKeyPem, headers, NOW + 61_000).ok, false)
  assert.equal(verifyConnect(C.publicKeyPem, headers, NOW - 61_000).ok, false)
  assert.equal(verifyConnect(C.publicKeyPem, headers, NOW + 60_000).ok, true)
})

test('verifyConnect refuses another server id', () => {
  assert.equal(verifyConnect(C.publicKeyPem, { ...headers, server: '99aa11bb-2222-4333-8444-555566667777' }, NOW).ok, false)
})

test('verifyConnect refuses missing or malformed headers and a bad key', () => {
  assert.equal(verifyConnect(C.publicKeyPem, { ...headers, server: null }, NOW).ok, false)
  assert.equal(verifyConnect(C.publicKeyPem, { ...headers, timestamp: 'soon' }, NOW).ok, false)
  assert.equal(verifyConnect(C.publicKeyPem, { ...headers, signature: '' }, NOW).ok, false)
  assert.equal(verifyConnect('not a key', headers, NOW).ok, false)
})

test('replyCanonical matches the vector', () => {
  const lines = replyCanonical(R.serverId, R.nonce, R.status, bodyBytes()).split('\n')
  assert.equal(lines.length, 5)
  assert.equal(lines[0], 'mcloud-agent-reply-v1')
  assert.equal(lines[1], R.serverId)
  assert.equal(lines[2], R.nonce)
  assert.equal(lines[3], String(R.status))
  assert.match(lines[4], /^[0-9a-f]{64}$/)
  assert.equal(replyCanonical(R.serverId, R.nonce, R.status, bodyBytes()), R.canonical)
})

test('verifyReply accepts the vector', () => {
  assert.equal(verifyReply(R.publicKeyPem, R.serverId, R.nonce, reply), true)
})

test('verifyReply refuses another nonce', () => {
  assert.equal(verifyReply(R.publicKeyPem, R.serverId, R.nonce.replace(/.$/, '0'), reply), false)
})

test('verifyReply refuses a changed status', () => {
  assert.equal(verifyReply(R.publicKeyPem, R.serverId, R.nonce, { ...reply, status: 500 }), false)
})

test('verifyReply refuses a changed body', () => {
  assert.equal(verifyReply(R.publicKeyPem, R.serverId, R.nonce, { ...reply, body: Buffer.from('{"ok":false}').toString('base64') }), false)
})

test('verifyReply refuses another server, a missing signature and a bad key', () => {
  assert.equal(verifyReply(R.publicKeyPem, '99aa11bb-2222-4333-8444-555566667777', R.nonce, reply), false)
  assert.equal(verifyReply(R.publicKeyPem, R.serverId, R.nonce, { ...reply, signature: '' }), false)
  assert.equal(verifyReply('not a key', R.serverId, R.nonce, reply), false)
})

const goodRequest = { id: 'r1', method: 'POST', path: '/v1/containers', headers: { 'x-mcloud-server': 's' }, body: '', timeoutMs: 15000 }

test('parseRelayRequest accepts a well-formed request', () => {
  assert.deepEqual(parseRelayRequest(goodRequest), goodRequest)
})

test('parseRelayRequest refuses a path not starting with /v1/', () => {
  assert.equal(parseRelayRequest({ ...goodRequest, path: '/admin' }), null)
  assert.equal(parseRelayRequest({ ...goodRequest, path: 'v1/health' }), null)
})

test('parseRelayRequest refuses a bad method, headers, body or timeout', () => {
  assert.equal(parseRelayRequest({ ...goodRequest, method: 'PATCH' }), null)
  assert.equal(parseRelayRequest({ ...goodRequest, headers: { a: 1 } }), null)
  assert.equal(parseRelayRequest({ ...goodRequest, body: 5 }), null)
  assert.equal(parseRelayRequest({ ...goodRequest, timeoutMs: 0 }), null)
  assert.equal(parseRelayRequest({ ...goodRequest, id: '' }), null)
  assert.equal(parseRelayRequest(null), null)
})

test('parseRelayReply accepts a well-formed reply', () => {
  assert.deepEqual(parseRelayReply(reply), reply)
})

test('parseRelayReply refuses a non-integer status', () => {
  assert.equal(parseRelayReply({ ...reply, status: 200.5 }), null)
  assert.equal(parseRelayReply({ ...reply, status: '200' }), null)
  assert.equal(parseRelayReply({ ...reply, signature: 1 }), null)
  assert.equal(parseRelayReply([]), null)
})
