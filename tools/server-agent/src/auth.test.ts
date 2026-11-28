import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { signAgentRequest } from '@mcloud/agent-protocol/signing'
import { createAuthenticator } from './auth'

const pair = () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  return { privateKey, pem: publicKey.export({ type: 'spki', format: 'pem' }).toString() }
}
const UUID = '00000000-0000-0000-0000-000000000001'
const NOW = 1_800_000_000_000

function signed(privateKey: ReturnType<typeof pair>['privateKey'], over: { body?: string; now?: number; nonce?: string; uuid?: string } = {}) {
  const body = over.body ?? ''
  const headers = signAgentRequest(privateKey, { serverUuid: UUID, method: 'POST', path: '/v1/containers', body, now: over.now ?? NOW, nonce: over.nonce })
  if (over.uuid) headers['x-mcloud-server'] = over.uuid
  return { method: 'POST', path: '/v1/containers', headers: headers as Record<string, string>, body }
}

test('valid request passes, a repeated nonce fails', () => {
  const k = pair()
  const auth = createAuthenticator({ serverUuid: UUID, publicKeys: [k.pem], now: () => NOW })
  const req = signed(k.privateKey)
  assert.equal(auth(req), true)
  assert.equal(auth(req), false)
})

test('wrong server uuid fails', () => {
  const k = pair()
  const auth = createAuthenticator({ serverUuid: UUID, publicKeys: [k.pem], now: () => NOW })
  assert.equal(auth(signed(k.privateKey, { uuid: 'other' })), false)
})

test('timestamp 61 s old fails', () => {
  const k = pair()
  const auth = createAuthenticator({ serverUuid: UUID, publicKeys: [k.pem], now: () => NOW })
  assert.equal(auth(signed(k.privateKey, { now: NOW - 61_000 })), false)
})

test('body changed after signing fails', () => {
  const k = pair()
  const auth = createAuthenticator({ serverUuid: UUID, publicKeys: [k.pem], now: () => NOW })
  const req = signed(k.privateKey, { body: '{"a":1}' })
  assert.equal(auth({ ...req, body: '{"a":2}' }), false)
})

test('a request signed by the second trusted key passes', () => {
  const a = pair()
  const b = pair()
  const auth = createAuthenticator({ serverUuid: UUID, publicKeys: [a.pem, b.pem], now: () => NOW })
  assert.equal(auth(signed(b.privateKey)), true)
})

test('an unsigned request fails', () => {
  const k = pair()
  const auth = createAuthenticator({ serverUuid: UUID, publicKeys: [k.pem], now: () => NOW })
  assert.equal(auth({ method: 'GET', path: '/v1/health', headers: {}, body: '' }), false)
})

test('precheck: only well-formed headers for this server inside the skew window pass', () => {
  const k = pair()
  const auth = createAuthenticator({ serverUuid: UUID, publicKeys: [k.pem], now: () => NOW })
  const ok = signed(k.privateKey).headers
  assert.equal(auth.precheck(ok), true)
  assert.equal(auth.precheck({}), false)
  assert.equal(auth.precheck({ ...ok, 'x-mcloud-server': 'other' }), false)
  assert.equal(auth.precheck(signed(k.privateKey, { now: NOW - 61_000 }).headers), false)
  assert.equal(auth.precheck({ ...ok, 'x-mcloud-timestamp': 'soon' }), false)
  assert.equal(auth.precheck({ ...ok, 'x-mcloud-nonce': 'short' }), false)
  const { 'x-mcloud-signature': _sig, ...noSig } = ok
  assert.equal(auth.precheck(noSig), false)
  // precheck alone never authenticates: a bad signature still fails the full check
  assert.equal(auth({ ...signed(k.privateKey), headers: { ...ok, 'x-mcloud-signature': 'AAAA' } }), false)
})
