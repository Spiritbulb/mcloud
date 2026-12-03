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
  base64urlToBytes,
  checkConnectTimestamp,
  checkReplay,
  decideConnect,
  derToRawSignature,
  errorResponse,
  interpretCertResponse,
  isUuid,
  mayFetchCert,
  onRequest,
  pemToSpki,
  readRelayRequest,
  requestTimeoutMs,
  routeRequest,
  secretMatches,
  signatureId,
  verifyConnectSignature,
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

test('refetches the certificate after a failed check', async () => {
  let fetches = 0
  const fetchCert = async (): Promise<CertLookup> => {
    fetches++
    return { kind: 'cert', certPem: 'NEW' }
  }
  const verify = async (pem: string) => pem === 'NEW'
  assert.deepEqual(await decideConnect('OLD', fetchCert, verify), { action: 'accept', cache: 'NEW' })
  assert.equal(fetches, 1)
  // With the new certificate cached, the next connect needs no fetch.
  assert.deepEqual(await decideConnect('NEW', fetchCert, verify), { action: 'accept', cache: undefined })
  assert.equal(fetches, 1)
})

test('connect with nothing cached fetches, and a bad signature is 401 with the fetched cert kept', async () => {
  const fetchCert = async (): Promise<CertLookup> => ({ kind: 'cert', certPem: 'PINNED' })
  assert.deepEqual(await decideConnect(null, fetchCert, async () => true), { action: 'accept', cache: 'PINNED' })
  assert.deepEqual(await decideConnect(null, fetchCert, async () => false), { action: 'reject', status: 401, cache: 'PINNED' })
  assert.deepEqual(await decideConnect('PINNED', fetchCert, async () => false), { action: 'reject', status: 401, cache: undefined })
})

test('a removed server is 410 and drops the cache; a failing platform is a retryable 401', async () => {
  assert.deepEqual(await decideConnect('OLD', async () => ({ kind: 'removed' }), async () => false), { action: 'reject', status: 410, cache: null })
  assert.deepEqual(await decideConnect('OLD', async () => ({ kind: 'unavailable' }), async () => false), { action: 'reject', status: 401, cache: undefined })
  assert.deepEqual(await decideConnect(null, async () => { throw new Error('network') }, async () => true), { action: 'reject', status: 401, cache: undefined })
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

test('routeRequest recognises the two endpoints and only uuids', () => {
  assert.deepEqual(routeRequest('GET', '/v1/connect'), { kind: 'connect' })
  assert.deepEqual(routeRequest('POST', `/v1/servers/${FIXTURE_SERVER}/request`), { kind: 'request', serverId: FIXTURE_SERVER })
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
