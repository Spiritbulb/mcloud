import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CONNECT_VECTOR, REPLY_VECTOR, connectCanonical } from '@mcloud/agent-protocol/relay'
import {
  ChunkAssembler,
  MAX_FRAME_BYTES,
  MAX_TIMEOUT_MS,
  PendingRequests,
  RelayError,
  RelaySession,
  CERT_TTL_MS,
  CLOSE_REMOVED,
  base64urlToBytes,
  checkConnectTimestamp,
  checkReplay,
  decideConnect,
  derToRawSignature,
  disconnectAgent,
  errorResponse,
  gateRequest,
  interpretCertResponse,
  isUuid,
  mayFetchCert,
  onRequest,
  pemToSpki,
  readCachedCert,
  readRelayRequest,
  requestTimeoutMs,
  routeRequest,
  secretMatches,
  signatureId,
  verifyConnectSignature,
  type CachedCert,
  type CertLookup,
} from './relay-logic'

// A self-signed P-256 certificate made once with openssl, the shape the agent pins at enrolment, with
// its public key as `openssl x509 -pubkey` prints it and one connect signed by its (discarded) key.
const FIXTURE_CERT_PEM = `-----BEGIN CERTIFICATE-----
MIIBkzCCATmgAwIBAgIUIBCv3DvK8Xlyhqr/f541BE1Cdp0wCgYIKoZIzj0EAwIw
HzEdMBsGA1UEAwwUbWNsb3VkLWFnZW50LWZpeHR1cmUwHhcNMjYxMjAzMTAxNDI5
WhcNMzYxMTMwMTAxNDI5WjAfMR0wGwYDVQQDDBRtY2xvdWQtYWdlbnQtZml4dHVy
ZTBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABOHv4wtkECJSYRdfYKSJ3QRJcLHe
XYJQLEoQlhGMxRgh5N8QC8SV7vrF2qqjwBUwgG+mPVINhgurKv/gC7dhHGGjUzBR
MB0GA1UdDgQWBBRiLlVzdgbb9gdVLAsEUcMnxgcGejAfBgNVHSMEGDAWgBRiLlVz
dgbb9gdVLAsEUcMnxgcGejAPBgNVHRMBAf8EBTADAQH/MAoGCCqGSM49BAMCA0gA
MEUCIBG+rd03BRZN0hgDV5mJ9e/TDhjpptNrOYcThFFoV0D7AiEA/Le8IJI9ItAT
5N+aOUGHd7IOJv6SbqK5PFU537A0pJg=
-----END CERTIFICATE-----
`
const FIXTURE_PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE4e/jC2QQIlJhF19gpIndBElwsd5d
glAsShCWEYzFGCHk3xALxJXu+sXaqqPAFTCAb6Y9Ug2GC6sq/+ALt2EcYQ==
-----END PUBLIC KEY-----
`
const FIXTURE_SERVER = '00aa11bb-2222-4333-8444-555566667777'
const FIXTURE_TIMESTAMP = 1796202000
const FIXTURE_CONNECT_SIGNATURE =
  'MEUCIQDlYmMuB8hwlv8CwbdZaIRdxa39JX56n19WphoHP3oyiQIgIQa9PKRI8AOrBQD6c9_kNDg6t5dQYEsU1jpVr7QAY6Y'

function b64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64')
}

function reply(id: string, body = 'eyJvayI6dHJ1ZX0='): { id: string; status: number; body: string; signature: string } {
  return { id, status: 200, body, signature: 'sig' }
}

function chunksOf(json: string, size: number, id: string) {
  const bytes = new TextEncoder().encode(json)
  const out = []
  for (let off = 0, seq = 0; off < bytes.length; off += size, seq++) {
    out.push({ type: 'chunk' as const, id, seq, last: off + size >= bytes.length, data: b64(bytes.subarray(off, off + size)) })
  }
  return out
}

async function rejection(p: Promise<unknown>): Promise<RelayError> {
  try {
    await p
  } catch (e) {
    assert.ok(e instanceof RelayError, `expected a RelayError, got ${String(e)}`)
    return e
  }
  assert.fail('expected the promise to reject')
}

// --- signatures -------------------------------------------------------------------------------

test("derToRawSignature converts the reply vector's signature", async () => {
  const der = base64urlToBytes(REPLY_VECTOR.signature)
  assert.ok(der)
  const raw = derToRawSignature(der)
  assert.equal(raw.length, 64)
  const key = await crypto.subtle.importKey('spki', pemToSpki(REPLY_VECTOR.publicKeyPem), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
  const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, raw, new TextEncoder().encode(REPLY_VECTOR.canonical))
  assert.equal(ok, true)
})

test('derToRawSignature refuses what is not an ECDSA signature', () => {
  assert.throws(() => derToRawSignature(new Uint8Array([1, 2, 3])))
  assert.throws(() => derToRawSignature(new Uint8Array([0x30, 0x02, 0x02, 0x00])))
})

test('pemToSpki pulls the public key out of a certificate', () => {
  assert.deepEqual(Buffer.from(pemToSpki(FIXTURE_CERT_PEM)), Buffer.from(pemToSpki(FIXTURE_PUBLIC_KEY_PEM)))
})

test('verifyConnectSignature accepts the connect vector and the fixture certificate', async () => {
  const vector = base64urlToBytes(CONNECT_VECTOR.signature)!
  assert.equal(await verifyConnectSignature(CONNECT_VECTOR.publicKeyPem, CONNECT_VECTOR.serverId, CONNECT_VECTOR.timestamp, vector), true)
  const fixture = base64urlToBytes(FIXTURE_CONNECT_SIGNATURE)!
  assert.equal(connectCanonical(FIXTURE_SERVER, FIXTURE_TIMESTAMP).startsWith('mcloud-agent-connect-v1'), true)
  assert.equal(await verifyConnectSignature(FIXTURE_CERT_PEM, FIXTURE_SERVER, FIXTURE_TIMESTAMP, fixture), true)
})

test('verifyConnectSignature refuses another timestamp, another key, or garbage', async () => {
  const fixture = base64urlToBytes(FIXTURE_CONNECT_SIGNATURE)!
  assert.equal(await verifyConnectSignature(FIXTURE_CERT_PEM, FIXTURE_SERVER, FIXTURE_TIMESTAMP + 1, fixture), false)
  assert.equal(await verifyConnectSignature(CONNECT_VECTOR.publicKeyPem, FIXTURE_SERVER, FIXTURE_TIMESTAMP, fixture), false)
  assert.equal(await verifyConnectSignature(FIXTURE_CERT_PEM, FIXTURE_SERVER, FIXTURE_TIMESTAMP, new Uint8Array([1, 2])), false)
  assert.equal(await verifyConnectSignature('not a pem', FIXTURE_SERVER, FIXTURE_TIMESTAMP, fixture), false)
})

test('checkConnectTimestamp allows 60 s of skew either way', () => {
  const now = FIXTURE_TIMESTAMP * 1000
  assert.equal(checkConnectTimestamp(String(FIXTURE_TIMESTAMP), now), FIXTURE_TIMESTAMP)
  assert.equal(checkConnectTimestamp(String(FIXTURE_TIMESTAMP - 60), now), FIXTURE_TIMESTAMP - 60)
  assert.equal(checkConnectTimestamp(String(FIXTURE_TIMESTAMP + 61), now), null)
  assert.equal(checkConnectTimestamp(String(FIXTURE_TIMESTAMP - 61), now), null)
  assert.equal(checkConnectTimestamp('12x', now), null)
  assert.equal(checkConnectTimestamp(null, now), null)
})

test('refuses a replayed connect signature, however it is re-encoded', () => {
  const der = base64urlToBytes(FIXTURE_CONNECT_SIGNATURE)!
  const r = signatureId(der)!
  assert.equal(r.length, 64)
  assert.equal(signatureId(new Uint8Array([1, 2])), null)
  // The same r with a different s (as an (r, n-s) copy would have) has the same id.
  const raw = derToRawSignature(der)
  const flipped = new Uint8Array([0x30, 0x44, 0x02, 0x20, ...raw.subarray(0, 32), 0x02, 0x20, 0x01, ...raw.subarray(33, 64)])
  assert.equal(signatureId(flipped), r)

  const now = 1_000_000
  const first = checkReplay([], r, now)
  assert.equal(first.fresh, true)
  assert.equal(checkReplay(first.seen, r, now + 119_000).fresh, false)
  const later = checkReplay(first.seen, r, now + 121_000)
  assert.equal(later.fresh, true)
  assert.equal(later.seen.length, 1)
  assert.equal(checkReplay(first.seen, 'other', now + 1000).seen.length, 2)
})

// --- pending requests -------------------------------------------------------------------------

test('pending request resolves on its reply', async () => {
  const pending = new PendingRequests()
  const p = pending.add('r1', 1000)
  assert.equal(pending.settle(reply('r1')), true)
  assert.deepEqual(await p, reply('r1'))
  assert.equal(pending.size, 0)
})

test('pending request rejects with timeout after timeoutMs', async () => {
  const pending = new PendingRequests()
  const started = Date.now()
  const err = await rejection(pending.add('r1', 30))
  assert.equal(err.code, 'timeout')
  assert.ok(Date.now() - started >= 25)
  assert.equal(pending.settle(reply('r1')), false)
})

test('failAll rejects every pending request', async () => {
  const pending = new PendingRequests()
  const a = pending.add('a', 10_000)
  const b = pending.add('b', 10_000)
  pending.failAll('closed')
  assert.equal((await rejection(a)).code, 'closed')
  assert.equal((await rejection(b)).code, 'closed')
  assert.equal(pending.size, 0)
})

test('settle ignores an unknown id', async () => {
  const pending = new PendingRequests()
  const p = pending.add('known', 10_000)
  assert.equal(pending.settle(reply('unknown')), false)
  assert.equal(pending.size, 1)
  pending.settle(reply('known'))
  await p
})

test('a second request with a pending id is refused', async () => {
  const pending = new PendingRequests()
  const first = pending.add('r1', 10_000)
  assert.equal((await rejection(pending.add('r1', 10_000))).code, 'duplicate')
  pending.settle(reply('r1'))
  assert.deepEqual(await first, reply('r1'))
})

// --- chunked replies --------------------------------------------------------------------------

test('reassembles a chunked reply', () => {
  const body = b64(new Uint8Array(2 * MAX_FRAME_BYTES + 10).fill(7))
  const whole = reply('r1', body)
  const frames = chunksOf(JSON.stringify(whole), MAX_FRAME_BYTES, 'r1')
  assert.ok(frames.length >= 3)
  const chunks = new ChunkAssembler()
  for (const f of frames.slice(0, -1)) assert.equal(chunks.push(f), null)
  assert.deepEqual(chunks.push(frames[frames.length - 1]), whole)
})

test('refuses a chunked reply over 5 MB', () => {
  const chunks = new ChunkAssembler()
  const data = b64(new Uint8Array(MAX_FRAME_BYTES))
  let seq = 0
  let refused: unknown = null
  for (; seq < 20; seq++) {
    try {
      chunks.push({ id: 'big', seq, last: false, data })
    } catch (e) {
      refused = e
      break
    }
  }
  assert.ok(refused instanceof RelayError && refused.code === 'too_large', String(refused))
  assert.ok(seq > 10 && seq < 20)
  // The partial reply is dropped: a later chunk of it is out of sequence.
  assert.throws(() => chunks.push({ id: 'big', seq: seq + 1, last: true, data }), (e: unknown) => e instanceof RelayError && e.code === 'bad_chunk')
})

test('refuses chunks out of sequence or not making a reply', () => {
  const chunks = new ChunkAssembler()
  assert.throws(() => chunks.push({ id: 'r1', seq: 1, last: true, data: 'AA==' }), (e: unknown) => e instanceof RelayError && e.code === 'bad_chunk')
  assert.throws(() => chunks.push({ id: 'r2', seq: 0, last: true, data: b64(new TextEncoder().encode('{"no":1}')) }), (e: unknown) => e instanceof RelayError && e.code === 'bad_chunk')
  const other = chunksOf(JSON.stringify(reply('other')), 1000, 'r3')
  assert.throws(() => chunks.push(other[0]), (e: unknown) => e instanceof RelayError && e.code === 'bad_chunk')
})

// --- the session the Durable Object keeps per socket ------------------------------------------

test('session settles a reply frame and answers pong to ping', async () => {
  const session = new RelaySession()
  const p = session.pending.add('r1', 10_000)
  assert.equal(session.onMessage(JSON.stringify({ type: 'ping' })), JSON.stringify({ type: 'pong' }))
  assert.equal(session.onMessage(JSON.stringify({ type: 'reply', reply: reply('r1') })), null)
  assert.deepEqual(await p, reply('r1'))
})

test('session reassembles chunks for a pending request and fails it when they are too big', async () => {
  const session = new RelaySession()
  const p = session.pending.add('r1', 10_000)
  for (const f of chunksOf(JSON.stringify(reply('r1')), 8, 'r1')) session.onMessage(JSON.stringify(f))
  assert.deepEqual(await p, reply('r1'))

  const big = session.pending.add('r2', 10_000)
  const data = b64(new Uint8Array(MAX_FRAME_BYTES))
  for (let seq = 0; seq < 20; seq++) session.onMessage(JSON.stringify({ type: 'chunk', id: 'r2', seq, last: false, data }))
  assert.equal((await rejection(big)).code, 'too_large')
})

test('session ignores frames for requests nobody is waiting for, and junk', () => {
  const session = new RelaySession()
  assert.equal(session.onMessage(JSON.stringify({ type: 'reply', reply: reply('ghost') })), null)
  assert.equal(session.onMessage(JSON.stringify({ type: 'chunk', id: 'ghost', seq: 0, last: false, data: 'AA==' })), null)
  assert.equal(session.onMessage('not json'), null)
  assert.equal(session.onMessage(new ArrayBuffer(4)), null)
  assert.equal(session.chunks.size, 0)
})

test('replaces the old socket and fails its pending requests', async () => {
  const session = new RelaySession()
  const inFlight = session.pending.add('r1', 10_000)
  session.pending.add('r2', 10_000).catch(() => {})
  session.onMessage(JSON.stringify({ type: 'chunk', id: 'r2', seq: 0, last: false, data: 'AA==' }))
  session.reset('replaced')
  const err = await rejection(inFlight)
  assert.equal(err.code, 'replaced')
  assert.deepEqual(errorResponse(err.code), { status: 503, body: { code: 'no_agent' } })
  assert.equal(session.pending.size, 0)
  assert.equal(session.chunks.size, 0)
})

// --- connect decisions ------------------------------------------------------------------------

const NOW = 1_800_000_000_000
const freshCert = (pem: string): CachedCert => ({ pem, fetchedAt: NOW - 1000 })
const staleCert = (pem: string): CachedCert => ({ pem, fetchedAt: NOW - CERT_TTL_MS - 1 })
const noFetch = async (): Promise<CertLookup> => assert.fail('the platform was asked')

test('refetches the certificate after a failed check', async () => {
  let fetches = 0
  const fetchCert = async (): Promise<CertLookup> => {
    fetches++
    return { kind: 'cert', certPem: 'NEW' }
  }
  const verify = async (pem: string) => pem === 'NEW'
  assert.deepEqual(await decideConnect(freshCert('OLD'), NOW, fetchCert, verify), { action: 'accept', cache: { pem: 'NEW', fetchedAt: NOW } })
  assert.equal(fetches, 1)
  // With the new certificate cached, the next connect needs no fetch.
  assert.deepEqual(await decideConnect({ pem: 'NEW', fetchedAt: NOW }, NOW + 1000, fetchCert, verify), { action: 'accept', cache: undefined })
  assert.equal(fetches, 1)
})

test('connect with nothing cached fetches, and a bad signature is 401 with the fetched cert kept', async () => {
  const fetchCert = async (): Promise<CertLookup> => ({ kind: 'cert', certPem: 'PINNED' })
  const pinned = { pem: 'PINNED', fetchedAt: NOW }
  assert.deepEqual(await decideConnect(null, NOW, fetchCert, async () => true), { action: 'accept', cache: pinned })
  assert.deepEqual(await decideConnect(null, NOW, fetchCert, async () => false), { action: 'reject', status: 401, cache: pinned })
  assert.deepEqual(await decideConnect(freshCert('PINNED'), NOW, fetchCert, async () => false), { action: 'reject', status: 401, cache: pinned })
})

test('a removed server is 410 and drops the cache; a failing platform is a retryable 401', async () => {
  assert.deepEqual(await decideConnect(freshCert('OLD'), NOW, async () => ({ kind: 'removed' }), async () => false), { action: 'reject', status: 410, cache: null })
  assert.deepEqual(await decideConnect(freshCert('OLD'), NOW, async () => ({ kind: 'unavailable' }), async () => false), { action: 'reject', status: 401, cache: undefined })
  assert.deepEqual(await decideConnect(null, NOW, async () => { throw new Error('network') }, async () => true), { action: 'reject', status: 401, cache: undefined })
})

test('cached cert within TTL accepts without a fetch', async () => {
  assert.deepEqual(await decideConnect(freshCert('PINNED'), NOW, noFetch, async (pem) => pem === 'PINNED'), { action: 'accept', cache: undefined })
  const edge = { pem: 'PINNED', fetchedAt: NOW - CERT_TTL_MS + 1 }
  assert.deepEqual(await decideConnect(edge, NOW, noFetch, async () => true), { action: 'accept', cache: undefined })
})

test('cached cert past TTL and platform says removed → 410 and cache dropped', async () => {
  let fetches = 0
  const removed = async (): Promise<CertLookup> => {
    fetches++
    return { kind: 'removed' }
  }
  // The signature still verifies against the cache, but a stale cache is not enough.
  assert.deepEqual(await decideConnect(staleCert('PINNED'), NOW, removed, async () => true), { action: 'reject', status: 410, cache: null })
  assert.equal(fetches, 1)
})

test('cached cert past TTL and platform unavailable → accept with the stale cert', async () => {
  const verify = async (pem: string) => pem === 'PINNED'
  for (const fetchCert of [async (): Promise<CertLookup> => ({ kind: 'unavailable' }), async (): Promise<CertLookup> => { throw new Error('network') }]) {
    assert.deepEqual(await decideConnect(staleCert('PINNED'), NOW, fetchCert, verify), { action: 'accept', cache: undefined })
  }
  // A stale cert is a fallback for the platform's outage, not a pass: a bad signature is still refused.
  assert.deepEqual(await decideConnect(staleCert('PINNED'), NOW, async () => ({ kind: 'unavailable' }), async () => false), { action: 'reject', status: 401, cache: undefined })
})

test('cached cert past TTL and platform returns a new cert → old key refused', async () => {
  const signedWithOldKey = async (pem: string) => pem === 'OLD'
  assert.deepEqual(await decideConnect(staleCert('OLD'), NOW, async () => ({ kind: 'cert', certPem: 'NEW' }), signedWithOldKey), {
    action: 'reject',
    status: 401,
    cache: { pem: 'NEW', fetchedAt: NOW },
  })
  // and the refreshed cache keeps refusing it without another fetch
  let fetches = 0
  const again = async (): Promise<CertLookup> => {
    fetches++
    return { kind: 'unavailable' }
  }
  assert.deepEqual(await decideConnect({ pem: 'NEW', fetchedAt: NOW }, NOW + 1000, again, signedWithOldKey), { action: 'reject', status: 401, cache: undefined })
  assert.equal(fetches, 1) // only the throttled refetch after the failed check, which cannot fall back to a fresh cache
})

test('readCachedCert reads what storage holds, treating a bare PEM as stale', () => {
  assert.deepEqual(readCachedCert({ pem: 'P', fetchedAt: 5 }), { pem: 'P', fetchedAt: 5 })
  assert.deepEqual(readCachedCert('P'), { pem: 'P', fetchedAt: 0 })
  for (const v of [undefined, null, '', 7, { pem: 'P' }, { pem: '', fetchedAt: 1 }]) assert.equal(readCachedCert(v), null)
})

// --- removing a server ------------------------------------------------------------------------

test('disconnect closes the agent socket as removed, fails pending requests and clears the cached cert', async () => {
  const session = new RelaySession()
  const inFlight = session.pending.add('r1', 10_000)
  session.onMessage(JSON.stringify({ type: 'chunk', id: 'r1', seq: 0, last: false, data: 'AA==' }))
  const closed: Array<[number | undefined, string | undefined]> = []
  const sockets = [
    { close: (code?: number, reason?: string) => void closed.push([code, reason]) },
    { close: () => { throw new Error('already closed') } },
  ]
  let forgot = 0
  assert.deepEqual(disconnectAgent(sockets, session, () => void forgot++), { status: 204 })
  assert.deepEqual(closed, [[CLOSE_REMOVED, 'removed']])
  assert.equal(CLOSE_REMOVED, 4410)
  assert.equal((await rejection(inFlight)).code, 'closed')
  assert.equal(session.pending.size, 0)
  assert.equal(session.chunks.size, 0)
  assert.equal(forgot, 1)
  // With the cache gone, the agent's reconnect asks the platform and gets 410.
  assert.deepEqual(await decideConnect(null, NOW, async () => ({ kind: 'removed' }), async () => true), { action: 'reject', status: 410, cache: null })
})

test('the disconnect endpoint needs the platform secret', () => {
  const path = `/v1/servers/${FIXTURE_SERVER.toUpperCase()}/disconnect`
  assert.deepEqual(gateRequest('POST', path, new Headers({ 'x-relay-secret': 's3cret' }), 's3cret', NOW), { kind: 'disconnect', serverId: FIXTURE_SERVER })
  for (const h of [{}, { 'x-relay-secret': 'wrong' }] as Record<string, string>[]) {
    assert.deepEqual(gateRequest('POST', path, new Headers(h), 's3cret', NOW), { kind: 'answer', answer: { status: 401, body: { code: 'unauthorized' } } })
  }
  assert.deepEqual(gateRequest('POST', path, new Headers({ 'x-relay-secret': '' }), undefined, NOW).kind, 'answer')
  assert.deepEqual(gateRequest('GET', path, new Headers({ 'x-relay-secret': 's3cret' }), 's3cret', NOW), { kind: 'answer', answer: { status: 405, body: { code: 'method_not_allowed' } } })
})

// --- the Worker's gate on connects --------------------------------------------------------------

const connectHeaders = (over: Record<string, string | null> = {}): Headers => {
  const h = new Headers({
    upgrade: 'websocket',
    'x-mcloud-server': FIXTURE_SERVER,
    'x-mcloud-agent-timestamp': String(FIXTURE_TIMESTAMP),
    'x-mcloud-agent-signature': FIXTURE_CONNECT_SIGNATURE,
  })
  for (const [k, v] of Object.entries(over)) {
    if (v === null) h.delete(k)
    else h.set(k, v)
  }
  return h
}
const AT = FIXTURE_TIMESTAMP * 1000
const refused = (status: number, code: string) => ({ kind: 'answer', answer: { status, body: { code } } })

test('the Worker passes a well-formed connect to the object, with the server id lowercased', () => {
  assert.deepEqual(gateRequest('GET', '/v1/connect', connectHeaders(), undefined, AT), { kind: 'connect', serverId: FIXTURE_SERVER })
  const upper = gateRequest('GET', '/v1/connect', connectHeaders({ 'x-mcloud-server': FIXTURE_SERVER.toUpperCase() }), undefined, AT)
  assert.deepEqual(upper, { kind: 'connect', serverId: FIXTURE_SERVER })
  // The lowercased id is the one the signature is checked over (the agent signs its id as enrolled).
  assert.equal(connectCanonical(FIXTURE_SERVER, FIXTURE_TIMESTAMP), `mcloud-agent-connect-v1\n${FIXTURE_SERVER}\n${FIXTURE_TIMESTAMP}`)
})

test('the Worker refuses a connect with a bad timestamp before touching an object', () => {
  for (const ts of [null, '', 'abc', '1.5', '-1', String(FIXTURE_TIMESTAMP + 61), String(FIXTURE_TIMESTAMP - 61)]) {
    assert.deepEqual(gateRequest('GET', '/v1/connect', connectHeaders({ 'x-mcloud-agent-timestamp': ts }), undefined, AT), refused(401, 'unauthorized'), String(ts))
  }
  assert.equal(gateRequest('GET', '/v1/connect', connectHeaders({ 'x-mcloud-agent-timestamp': String(FIXTURE_TIMESTAMP + 60) }), undefined, AT).kind, 'connect')
})

test('the Worker refuses a connect whose signature is not base64url DER ECDSA', () => {
  const notDer = Buffer.from('hello world, not a signature').toString('base64url')
  for (const sig of [null, '', 'not+base64url/', notDer, FIXTURE_CONNECT_SIGNATURE.slice(0, 20)]) {
    assert.deepEqual(gateRequest('GET', '/v1/connect', connectHeaders({ 'x-mcloud-agent-signature': sig }), undefined, AT), refused(401, 'unauthorized'), String(sig))
  }
})

test('the Worker refuses a connect that is not an upgrade or names no server', () => {
  assert.deepEqual(gateRequest('GET', '/v1/connect', connectHeaders({ upgrade: null }), undefined, AT), refused(426, 'upgrade_required'))
  assert.deepEqual(gateRequest('GET', '/v1/connect', connectHeaders({ 'x-mcloud-server': 'nope' }), undefined, AT), refused(400, 'invalid'))
  assert.deepEqual(gateRequest('GET', '/v1/connect', connectHeaders({ 'x-mcloud-server': null }), undefined, AT), refused(400, 'invalid'))
  assert.deepEqual(gateRequest('GET', '/nope', connectHeaders(), undefined, AT), refused(404, 'not_found'))
})

test('the Worker lowercases a request path server id and checks the secret', () => {
  const path = `/v1/servers/${FIXTURE_SERVER.toUpperCase()}/request`
  assert.deepEqual(gateRequest('POST', path, new Headers({ 'x-relay-secret': 's' }), 's', NOW), { kind: 'request', serverId: FIXTURE_SERVER })
  assert.deepEqual(gateRequest('POST', path, new Headers({}), 's', NOW), refused(401, 'unauthorized'))
  assert.deepEqual(gateRequest('POST', '/v1/servers/nope/request', new Headers({ 'x-relay-secret': 's' }), 's', NOW), refused(400, 'invalid'))
})

test('interpretCertResponse maps the platform route', () => {
  assert.deepEqual(interpretCertResponse(200, { certPem: 'PEM' }), { kind: 'cert', certPem: 'PEM' })
  assert.deepEqual(interpretCertResponse(200, {}), { kind: 'unavailable' })
  assert.deepEqual(interpretCertResponse(404, { code: 'removed' }), { kind: 'removed' })
  assert.deepEqual(interpretCertResponse(404, null), { kind: 'unavailable' })
  for (const s of [400, 401, 409, 500, 502]) assert.deepEqual(interpretCertResponse(s, { code: 'not_enrolled' }), { kind: 'unavailable' })
})

test('mayFetchCert spaces fetches 5 s apart', () => {
  assert.equal(mayFetchCert(null, 1000), true)
  assert.equal(mayFetchCert(1000, 5999), false)
  assert.equal(mayFetchCert(1000, 6000), true)
})

// --- requests from the platform ---------------------------------------------------------------

test('answers 503 at once with no agent', () => {
  assert.deepEqual(onRequest(false), { status: 503, body: { code: 'no_agent' } })
  assert.equal(onRequest(true), null)
})

test('readRelayRequest parses the envelope and caps its timeout', () => {
  const env = { id: 'r1', method: 'GET', path: '/v1/health', headers: {}, body: '', timeoutMs: 999_999 }
  const r = readRelayRequest(JSON.stringify(env))
  assert.ok(r.ok)
  assert.equal(r.request.id, 'r1')
  assert.equal(requestTimeoutMs(r.request), MAX_TIMEOUT_MS)
  assert.equal(requestTimeoutMs({ ...r.request, timeoutMs: 5000 }), 5000)
  assert.deepEqual(readRelayRequest('{}'), { ok: false, status: 400, body: { code: 'invalid' } })
  assert.deepEqual(readRelayRequest('nope'), { ok: false, status: 400, body: { code: 'invalid' } })
})

test('errorResponse maps relay errors to statuses', () => {
  assert.deepEqual(errorResponse('timeout'), { status: 504, body: { code: 'timeout' } })
  assert.deepEqual(errorResponse('closed'), { status: 503, body: { code: 'no_agent' } })
  assert.deepEqual(errorResponse('too_large'), { status: 502, body: { code: 'reply_too_large' } })
  assert.deepEqual(errorResponse('bad_chunk'), { status: 502, body: { code: 'bad_reply' } })
  assert.deepEqual(errorResponse('duplicate'), { status: 409, body: { code: 'duplicate_id' } })
})

// --- the Worker's routing ---------------------------------------------------------------------

test('routeRequest recognises the three endpoints and only uuids', () => {
  assert.deepEqual(routeRequest('GET', '/v1/connect'), { kind: 'connect' })
  assert.deepEqual(routeRequest('POST', `/v1/servers/${FIXTURE_SERVER}/request`), { kind: 'request', serverId: FIXTURE_SERVER })
  assert.deepEqual(routeRequest('POST', `/v1/servers/${FIXTURE_SERVER.toUpperCase()}/disconnect`), { kind: 'disconnect', serverId: FIXTURE_SERVER })
  assert.deepEqual(routeRequest('POST', `/v1/servers/${FIXTURE_SERVER}/other`), { kind: 'not_found' })
  assert.deepEqual(routeRequest('POST', '/v1/servers/not-a-uuid/request'), { kind: 'bad_server' })
  assert.deepEqual(routeRequest('GET', `/v1/servers/${FIXTURE_SERVER}/request`), { kind: 'method_not_allowed' })
  assert.deepEqual(routeRequest('POST', '/v1/connect'), { kind: 'method_not_allowed' })
  assert.deepEqual(routeRequest('GET', '/'), { kind: 'not_found' })
  assert.equal(isUuid(FIXTURE_SERVER), true)
  assert.equal(isUuid(FIXTURE_SERVER.toUpperCase()), true)
  assert.equal(isUuid(`${FIXTURE_SERVER}x`), false)
})

test('secretMatches needs a configured secret and an exact match', () => {
  assert.equal(secretMatches('s3cret', 's3cret'), true)
  assert.equal(secretMatches('s3cre', 's3cret'), false)
  assert.equal(secretMatches('s3creT', 's3cret'), false)
  assert.equal(secretMatches(null, 's3cret'), false)
  assert.equal(secretMatches('', ''), false)
  assert.equal(secretMatches('x', undefined), false)
})

test('a request that times out drops its partial reply', async () => {
  const session = new RelaySession()
  const p = session.pending.add('slow', 20)
  session.onMessage(JSON.stringify({ type: 'chunk', id: 'slow', seq: 0, last: false, data: 'AA==' }))
  assert.equal(session.chunks.size, 1)
  assert.equal((await rejection(p)).code, 'timeout')
  assert.equal(session.chunks.size, 0)
})

test('begin refuses a duplicate request id and sends nothing', async () => {
  const session = new RelaySession()
  const request = { id: 'r1', method: 'GET' as const, path: '/v1/health', headers: {}, body: '', timeoutMs: 10_000 }
  const first = session.begin(request)
  assert.ok(first.ok)
  assert.deepEqual(JSON.parse(first.frame), { type: 'request', request })
  const second = session.begin({ ...request, timeoutMs: 999_999 })
  assert.equal(second.ok, false)
  assert.ok(!second.ok && !('frame' in second))
  assert.deepEqual(!second.ok && second.answer, { status: 409, body: { code: 'duplicate_id' } })
  // The original request is untouched and still gets its own reply.
  assert.equal(session.pending.size, 1)
  session.onMessage(JSON.stringify({ type: 'reply', reply: reply('r1') }))
  assert.deepEqual(await first.reply, reply('r1'))
})

test('begin ties the wait to the session, so a reset fails it', async () => {
  const session = new RelaySession()
  const r = session.begin({ id: 'r1', method: 'GET', path: '/v1/health', headers: {}, body: '', timeoutMs: 999_999 })
  assert.ok(r.ok)
  session.reset('closed')
  assert.equal((await rejection(r.reply)).code, 'closed')
})
