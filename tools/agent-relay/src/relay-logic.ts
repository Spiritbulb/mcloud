// tools/agent-relay/src/relay-logic.ts
// The relay's decisions, kept out of the Worker and the Durable Object so node can test them
// (docs/superpowers/specs/2026-12-03-agent-relay-design.md). Web APIs only: this runs in workerd.
//
// Chunked replies (the wire rule the agent follows): a reply whose `{"type":"reply",...}` frame would
// be over MAX_FRAME_BYTES is sent instead as `chunk` frames. Concatenating the base64-decoded `data` of
// chunks seq 0, 1, 2, ... (the one with `last: true` ends it) gives the UTF-8 JSON of the RelayReply
// object itself. Each chunk's `data` decodes to at most MAX_FRAME_BYTES bytes.
import { connectCanonical, parseRelayReply, parseRelayRequest, type RelayReply, type RelayRequest } from '@mcloud/agent-protocol/relay-wire'

/** Above this a reply travels as chunks; also the most a chunk's `data` decodes to. */
export const MAX_FRAME_BYTES = 512 * 1024
/** The v1 reply cap: the decoded reply body. */
export const MAX_REPLY_BODY_BYTES = 5 * 1024 * 1024
/** A reassembled reply's JSON: the 5 MB body as base64 plus room for the rest of the envelope. */
export const MAX_REPLY_JSON_BYTES = Math.ceil(MAX_REPLY_BODY_BYTES / 3) * 4 + 64 * 1024
/** The platform's envelope: a 1 MB request body as base64 plus the envelope. */
export const MAX_REQUEST_BYTES = 1.5 * 1024 * 1024
/** One WebSocket message from the agent: a full chunk (base64 of MAX_FRAME_BYTES) and its frame. */
export const MAX_INBOUND_MESSAGE_BYTES = 1024 * 1024
export const MAX_TIMEOUT_MS = 180_000
export const MAX_CLOCK_SKEW_SECONDS = 60
/** At most one certificate fetch per server this often, however many connects fail. */
export const CERT_REFETCH_INTERVAL_MS = 5_000
/** A cached certificate is trusted without asking the platform for this long after it was fetched. */
export const CERT_TTL_MS = 5 * 60_000
/** The close code an agent's socket gets when the platform removes its server. */
export const CLOSE_REMOVED = 4410

export type RelayErrorCode = 'timeout' | 'replaced' | 'closed' | 'duplicate' | 'too_large' | 'bad_chunk'

export class RelayError extends Error {
  readonly code: RelayErrorCode
  constructor(code: RelayErrorCode) {
    super(`relay: ${code}`)
    this.name = 'RelayError'
    this.code = code
  }
}

export type JsonAnswer = { status: number; body: Record<string, unknown> }

// --- Worker routing ---------------------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SERVER_PATH = /^\/v1\/servers\/([^/]+)\/(request|disconnect)$/

export function isUuid(s: string | null | undefined): s is string {
  return typeof s === 'string' && UUID.test(s)
}

export type Route =
  | { kind: 'connect' }
  | { kind: 'request'; serverId: string }
  | { kind: 'disconnect'; serverId: string }
  | { kind: 'bad_server' }
  | { kind: 'method_not_allowed' }
  | { kind: 'not_found' }

/** The endpoint a request is for. A server id in the path comes back lowercased. */
export function routeRequest(method: string, pathname: string): Route {
  if (pathname === '/v1/connect') return method === 'GET' ? { kind: 'connect' } : { kind: 'method_not_allowed' }
  const m = SERVER_PATH.exec(pathname)
  if (!m) return { kind: 'not_found' }
  if (method !== 'POST') return { kind: 'method_not_allowed' }
  const kind = m[2] === 'request' ? 'request' : 'disconnect'
  return isUuid(m[1]) ? { kind, serverId: m[1].toLowerCase() } : { kind: 'bad_server' }
}

/** Compares the platform's `x-relay-secret` without an early exit. An unset secret matches nothing. */
export function secretMatches(given: string | null, expected: string | undefined): boolean {
  if (!expected || given === null) return false
  const a = new TextEncoder().encode(given)
  const b = new TextEncoder().encode(expected)
  let diff = a.length ^ b.length
  for (let i = 0; i < b.length; i++) diff |= (a[i] ?? 0) ^ b[i]
  return diff === 0
}

// --- bytes, PEM and DER -----------------------------------------------------------------------

function base64ToBytes(s: string): Uint8Array<ArrayBuffer> | null {
  try {
    const bin = atob(s)
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
    return out
  } catch {
    return null
  }
}

export function base64urlToBytes(s: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) return null
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/')
  return base64ToBytes(b64 + '='.repeat((4 - (b64.length % 4)) % 4))
}

/** Bytes a base64 string decodes to, without decoding it. */
function base64DecodedLength(s: string): number {
  const pad = s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0
  return Math.floor((s.length * 3) / 4) - pad
}

type Tlv = { tag: number; start: number; content: number; end: number }

/** One DER element at `at`: its tag, where its content starts and where it ends. */
function readTlv(der: Uint8Array, at: number): Tlv {
  if (at + 2 > der.length) throw new Error('der: truncated')
  const tag = der[at]
  let len = der[at + 1]
  let content = at + 2
  if (len & 0x80) {
    const n = len & 0x7f
    if (n === 0 || n > 4 || content + n > der.length) throw new Error('der: bad length')
    len = 0
    for (let i = 0; i < n; i++) len = len * 256 + der[content + i]
    content += n
  }
  const end = content + len
  if (end > der.length) throw new Error('der: truncated')
  return { tag, start: at, content, end }
}

/**
 * The SubjectPublicKeyInfo of an X.509 certificate, as DER. WebCrypto cannot import a certificate, so
 * this walks Certificate → tbsCertificate → [version], serialNumber, signature, issuer, validity,
 * subject → subjectPublicKeyInfo.
 */
export function spkiFromCertificate(der: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  const cert = readTlv(der, 0)
  if (cert.tag !== 0x30) throw new Error('der: not a certificate')
  const tbs = readTlv(der, cert.content)
  if (tbs.tag !== 0x30) throw new Error('der: not a certificate')
  let el = readTlv(der, tbs.content)
  if (el.tag === 0xa0) el = readTlv(der, el.end) // [0] version
  // serialNumber, signature, issuer, validity, subject
  for (let i = 0; i < 5; i++) el = readTlv(der, el.end)
  if (el.tag !== 0x30 || el.end > tbs.end) throw new Error('der: no public key')
  return der.slice(el.start, el.end)
}

/** The SPKI DER for a `CERTIFICATE` or `PUBLIC KEY` PEM. Throws on anything else. */
export function pemToSpki(pem: string): Uint8Array<ArrayBuffer> {
  const m = /-----BEGIN (CERTIFICATE|PUBLIC KEY)-----([\s\S]+?)-----END \1-----/.exec(pem)
  if (!m) throw new Error('pem: not a certificate or public key')
  const der = base64ToBytes(m[2].replace(/\s+/g, ''))
  if (!der) throw new Error('pem: bad base64')
  return m[1] === 'CERTIFICATE' ? spkiFromCertificate(der) : der
}

/** An ASN.1 DER ECDSA P-256 signature (SEQUENCE { r, s }) as WebCrypto's raw r||s, 64 bytes. */
export function derToRawSignature(der: Uint8Array): Uint8Array<ArrayBuffer> {
  const seq = readTlv(der, 0)
  if (seq.tag !== 0x30 || seq.end !== der.length) throw new Error('signature: not a sequence')
  const out = new Uint8Array(64)
  let at = seq.content
  for (let i = 0; i < 2; i++) {
    const int = readTlv(der, at)
    if (int.tag !== 0x02 || int.end > seq.end) throw new Error('signature: not an integer')
    let v = der.subarray(int.content, int.end)
    while (v.length > 0 && v[0] === 0) v = v.subarray(1)
    if (v.length === 0 || v.length > 32) throw new Error('signature: bad integer')
    out.set(v, i * 32 + (32 - v.length))
    at = int.end
  }
  if (at !== seq.end) throw new Error('signature: trailing data')
  return out
}

/** Checks an agent's connect signature (DER, as sent) against its pinned certificate or key PEM. */
export async function verifyConnectSignature(pem: string, serverId: string, timestamp: number, derSignature: Uint8Array): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey('spki', pemToSpki(pem), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
    const data = new TextEncoder().encode(connectCanonical(serverId, timestamp))
    return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, derToRawSignature(derSignature), data)
  } catch {
    return false
  }
}

/** The connect timestamp (unix seconds) when it is within the clock skew of `nowMs`, else null. */
export function checkConnectTimestamp(header: string | null, nowMs: number): number | null {
  if (!header || !/^\d{1,12}$/.test(header)) return null
  const ts = Number(header)
  return Math.abs(nowMs / 1000 - ts) <= MAX_CLOCK_SKEW_SECONDS ? ts : null
}

export type SeenConnect = { r: string; at: number }

/** The `r` of a DER ECDSA signature as hex: the part a re-encoded or (r, n-s) copy of it keeps. */
export function signatureId(derSignature: Uint8Array): string | null {
  try {
    return [...derToRawSignature(derSignature).subarray(0, 32)].map((b) => b.toString(16).padStart(2, '0')).join('')
  } catch {
    return null
  }
}

/**
 * Connect replay memory. A captured connect is valid for the whole clock-skew window, so an accepted
 * signature is remembered for twice that and refused if it comes again. `seen` is pruned on the way.
 */
export function checkReplay(seen: SeenConnect[], r: string, nowMs: number): { fresh: boolean; seen: SeenConnect[] } {
  const kept = seen.filter((s) => nowMs - s.at <= 2 * MAX_CLOCK_SKEW_SECONDS * 1000)
  if (kept.some((s) => s.r === r)) return { fresh: false, seen: kept }
  return { fresh: true, seen: [...kept, { r, at: nowMs }] }
}

// --- the Worker's gate ------------------------------------------------------------------------

type HeaderSource = { get(name: string): string | null }

export type ConnectCredentials = { timestamp: number; signature: Uint8Array<ArrayBuffer>; sigId: string }

/**
 * An agent connect's timestamp (within the skew window) and signature (base64url of a well-formed DER
 * ECDSA signature), or null. Says nothing about whether the signature verifies.
 */
export function connectCredentials(headers: HeaderSource, nowMs: number): ConnectCredentials | null {
  const timestamp = checkConnectTimestamp(headers.get('x-mcloud-agent-timestamp'), nowMs)
  if (timestamp === null) return null
  const signature = base64urlToBytes(headers.get('x-mcloud-agent-signature') ?? '')
  const sigId = signature ? signatureId(signature) : null
  return signature && sigId ? { timestamp, signature, sigId } : null
}

export type WorkerDecision =
  | { kind: 'answer'; answer: JsonAnswer }
  | { kind: 'connect'; serverId: string }
  | { kind: 'request'; serverId: string }
  | { kind: 'disconnect'; serverId: string }

function answer(status: number, code: string): WorkerDecision {
  return { kind: 'answer', answer: { status, body: { code } } }
}

/**
 * Everything the Worker decides before it touches a Durable Object: the endpoint, the platform's
 * secret on its two endpoints, and for an agent's connect the upgrade, the server id, a timestamp in
 * the skew window and a well-formed signature. Junk connects are refused here, so they cost no Durable
 * Object request (the Free plan's daily quota). The server id comes back lowercased: it names the
 * object and is the id the object checks the signature over and asks the platform about.
 */
export function gateRequest(method: string, pathname: string, headers: HeaderSource, secret: string | undefined, nowMs: number): WorkerDecision {
  const route = routeRequest(method, pathname)
  switch (route.kind) {
    case 'not_found':
      return answer(404, 'not_found')
    case 'method_not_allowed':
      return answer(405, 'method_not_allowed')
    case 'bad_server':
      return answer(400, 'invalid')
    case 'request':
    case 'disconnect':
      return secretMatches(headers.get('x-relay-secret'), secret) ? route : answer(401, 'unauthorized')
    case 'connect': {
      if (headers.get('upgrade')?.toLowerCase() !== 'websocket') return answer(426, 'upgrade_required')
      const serverId = headers.get('x-mcloud-server')
      if (!isUuid(serverId)) return answer(400, 'invalid')
      if (!connectCredentials(headers, nowMs)) return answer(401, 'unauthorized')
      return { kind: 'connect', serverId: serverId.toLowerCase() }
    }
  }
}

// --- the connect decision ---------------------------------------------------------------------

export type CertLookup = { kind: 'cert'; certPem: string } | { kind: 'removed' } | { kind: 'unavailable' }

/** The platform's `GET /api/agent/relay/cert` answer. Only `404 {code:'removed'}` means gone for good. */
export function interpretCertResponse(status: number, body: unknown): CertLookup {
  const b = body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
  if (status === 200 && typeof b.certPem === 'string' && b.certPem) return { kind: 'cert', certPem: b.certPem }
  if (status === 404 && b.code === 'removed') return { kind: 'removed' }
  return { kind: 'unavailable' }
}

export function mayFetchCert(lastFetchAt: number | null, now: number): boolean {
  return lastFetchAt === null || now - lastFetchAt >= CERT_REFETCH_INTERVAL_MS
}

/** The certificate the object keeps, and when the platform gave it (ms). */
export type CachedCert = { pem: string; fetchedAt: number }

/** What storage holds under the certificate key. A bare PEM (before fetch times were kept) counts as stale. */
export function readCachedCert(stored: unknown): CachedCert | null {
  if (typeof stored === 'string' && stored) return { pem: stored, fetchedAt: 0 }
  if (!stored || typeof stored !== 'object') return null
  const { pem, fetchedAt } = stored as Record<string, unknown>
  return typeof pem === 'string' && pem && typeof fetchedAt === 'number' ? { pem, fetchedAt } : null
}

/** `cache`: a certificate to store, null to delete the cached one, undefined to leave it. */
export type ConnectDecision =
  | { action: 'accept'; cache: CachedCert | undefined }
  | { action: 'reject'; status: 401 | 410; cache: CachedCert | null | undefined }

/**
 * Whether to take an agent's connect. A certificate fetched within CERT_TTL_MS is trusted without
 * asking the platform. Otherwise, or when the check against it fails (Reinstall agent pins a new one),
 * the platform is asked: a certificate replaces the cache and is what the signature must verify
 * against (so an old key stops working within the TTL); `removed` drops the cache and is a 410, which
 * stops the agent. When the platform cannot answer (or the fetch is throttled), a stale cached
 * certificate is still used, so an outage never strands an agent; with nothing usable it is a
 * retryable 401.
 */
export async function decideConnect(
  cached: CachedCert | null,
  now: number,
  fetchCert: () => Promise<CertLookup>,
  verify: (pem: string) => Promise<boolean>,
): Promise<ConnectDecision> {
  const fresh = cached !== null && now - cached.fetchedAt < CERT_TTL_MS
  if (cached && fresh && (await verify(cached.pem))) return { action: 'accept', cache: undefined }
  let found: CertLookup
  try {
    found = await fetchCert()
  } catch {
    found = { kind: 'unavailable' }
  }
  if (found.kind === 'removed') return { action: 'reject', status: 410, cache: null }
  if (found.kind === 'unavailable') {
    if (cached && !fresh && (await verify(cached.pem))) return { action: 'accept', cache: undefined }
    return { action: 'reject', status: 401, cache: undefined }
  }
  const cache = { pem: found.certPem, fetchedAt: now }
  if (await verify(found.certPem)) return { action: 'accept', cache }
  return { action: 'reject', status: 401, cache }
}

// --- removing a server --------------------------------------------------------------------------

type Closable = { close(code?: number, reason?: string): void }

/**
 * `POST /v1/servers/<id>/disconnect` (the Worker has checked the secret): the platform removed this
 * server. Closes the agent's socket with CLOSE_REMOVED, fails what was sent down it and forgets the
 * certificate, so the agent's reconnect asks the platform and gets `410 removed`.
 */
export function disconnectAgent(sockets: Closable[], session: RelaySession, forgetCert: () => void): { status: 204 } {
  for (const ws of sockets) {
    try {
      ws.close(CLOSE_REMOVED, 'removed')
    } catch {
      // already closing
    }
  }
  session.reset('closed')
  forgetCert()
  return { status: 204 }
}

// --- requests from the platform ---------------------------------------------------------------

/** The answer to a platform request when no agent socket is open: at once, never after a wait. */
export function onRequest(socketPresent: boolean): JsonAnswer | null {
  return socketPresent ? null : { status: 503, body: { code: 'no_agent' } }
}

export function readRelayRequest(text: string): { ok: true; request: RelayRequest } | ({ ok: false } & JsonAnswer) {
  let v: unknown
  try {
    v = JSON.parse(text)
  } catch {
    v = null
  }
  const request = parseRelayRequest(v)
  return request ? { ok: true, request } : { ok: false, status: 400, body: { code: 'invalid' } }
}

export function requestTimeoutMs(request: RelayRequest): number {
  return Math.min(request.timeoutMs, MAX_TIMEOUT_MS)
}

/** What the platform gets when a request fails in the relay. It maps 503 to unreachable, 504 to timeout. */
export function errorResponse(code: RelayErrorCode): JsonAnswer {
  switch (code) {
    case 'timeout':
      return { status: 504, body: { code: 'timeout' } }
    case 'replaced':
    case 'closed':
      return { status: 503, body: { code: 'no_agent' } }
    case 'too_large':
      return { status: 502, body: { code: 'reply_too_large' } }
    case 'bad_chunk':
      return { status: 502, body: { code: 'bad_reply' } }
    case 'duplicate':
      return { status: 409, body: { code: 'duplicate_id' } }
  }
}

// --- pending requests and chunked replies -----------------------------------------------------

type Waiter = { resolve: (r: RelayReply) => void; reject: (e: RelayError) => void; timer: ReturnType<typeof setTimeout> }

/** Platform requests sent down the socket and waiting for their reply, by envelope id. Memory only. */
export class PendingRequests {
  private waiting = new Map<string, Waiter>()
  private onDone: (id: string) => void

  /** `onDone` runs whenever a request leaves the map (replied, timed out or failed). */
  constructor(onDone: (id: string) => void = () => {}) {
    this.onDone = onDone
  }

  get size(): number {
    return this.waiting.size
  }

  has(id: string): boolean {
    return this.waiting.has(id)
  }

  add(id: string, timeoutMs: number): Promise<RelayReply> {
    if (this.waiting.has(id)) return Promise.reject(new RelayError('duplicate'))
    return new Promise<RelayReply>((resolve, reject) => {
      const timer = setTimeout(() => this.fail(id, 'timeout'), timeoutMs)
      this.waiting.set(id, { resolve, reject, timer })
    })
  }

  /** Delivers a reply to its request. False when nobody is waiting for that id. */
  settle(reply: RelayReply): boolean {
    const w = this.waiting.get(reply.id)
    if (!w) return false
    this.waiting.delete(reply.id)
    clearTimeout(w.timer)
    this.onDone(reply.id)
    w.resolve(reply)
    return true
  }

  fail(id: string, code: RelayErrorCode): boolean {
    const w = this.waiting.get(id)
    if (!w) return false
    this.waiting.delete(id)
    clearTimeout(w.timer)
    this.onDone(id)
    w.reject(new RelayError(code))
    return true
  }

  failAll(reason: 'replaced' | 'closed'): void {
    for (const id of [...this.waiting.keys()]) this.fail(id, reason)
  }
}

export type ChunkFrame = { id: string; seq: number; last: boolean; data: string }

/** Reassembles chunked replies (see the wire rule at the top of this file), at most 5 MB of body each. */
export class ChunkAssembler {
  private parts = new Map<string, { next: number; bytes: number; pieces: Uint8Array[] }>()

  get size(): number {
    return this.parts.size
  }

  drop(id: string): void {
    this.parts.delete(id)
  }

  clear(): void {
    this.parts.clear()
  }

  /** The whole reply once its last chunk arrives, else null. Throws RelayError and forgets the id on a bad or oversized reply. */
  push(frame: ChunkFrame): RelayReply | null {
    const { id, seq, last, data } = frame
    let entry = this.parts.get(id)
    if (!entry) {
      if (seq !== 0) throw new RelayError('bad_chunk')
      entry = { next: 0, bytes: 0, pieces: [] }
      this.parts.set(id, entry)
    }
    const fail = (code: RelayErrorCode): never => {
      this.parts.delete(id)
      throw new RelayError(code)
    }
    if (seq !== entry.next) fail('bad_chunk')
    if (base64DecodedLength(data) > MAX_FRAME_BYTES) fail('bad_chunk')
    const piece = base64ToBytes(data)
    if (!piece) return fail('bad_chunk')
    entry.bytes += piece.length
    if (entry.bytes > MAX_REPLY_JSON_BYTES) fail('too_large')
    entry.pieces.push(piece)
    entry.next++
    if (!last) return null

    this.parts.delete(id)
    const whole = new Uint8Array(entry.bytes)
    let off = 0
    for (const p of entry.pieces) {
      whole.set(p, off)
      off += p.length
    }
    let reply: RelayReply | null = null
    try {
      reply = parseRelayReply(JSON.parse(new TextDecoder().decode(whole)))
    } catch {
      reply = null
    }
    if (!reply || reply.id !== id) throw new RelayError('bad_chunk')
    if (base64DecodedLength(reply.body) > MAX_REPLY_BODY_BYTES) throw new RelayError('too_large')
    return reply
  }
}

export const PING_FRAME = JSON.stringify({ type: 'ping' })
export const PONG_FRAME = JSON.stringify({ type: 'pong' })

/** What the Durable Object keeps for the agent's socket: requests in flight and replies being reassembled. */
export class RelaySession {
  readonly chunks = new ChunkAssembler()
  readonly pending = new PendingRequests((id) => this.chunks.drop(id))

  /**
   * Handles one message from the agent. Returns a frame to send back (pong), or null. Frames for ids
   * nobody is waiting for are dropped, so a stray agent cannot make the relay hold memory.
   */
  onMessage(message: string | ArrayBuffer): string | null {
    if (typeof message !== 'string' || message.length > MAX_INBOUND_MESSAGE_BYTES) return null
    let frame: Record<string, unknown>
    try {
      const v: unknown = JSON.parse(message)
      if (!v || typeof v !== 'object') return null
      frame = v as Record<string, unknown>
    } catch {
      return null
    }
    switch (frame.type) {
      case 'ping':
        return PONG_FRAME
      case 'reply': {
        const reply = parseRelayReply(frame.reply)
        if (!reply) return null
        if (base64DecodedLength(reply.body) > MAX_REPLY_BODY_BYTES) this.pending.fail(reply.id, 'too_large')
        else this.pending.settle(reply)
        return null
      }
      case 'chunk': {
        const { id, seq, last, data } = frame
        if (typeof id !== 'string' || !this.pending.has(id)) return null
        if (typeof seq !== 'number' || typeof last !== 'boolean' || typeof data !== 'string') {
          this.chunks.drop(id)
          this.pending.fail(id, 'bad_chunk')
          return null
        }
        try {
          const reply = this.chunks.push({ id, seq, last, data })
          if (reply) this.pending.settle(reply)
        } catch (e) {
          this.pending.fail(id, e instanceof RelayError ? e.code : 'bad_chunk')
        }
        return null
      }
      default:
        return null
    }
  }

  /**
   * Starts a platform request: the frame to send down the socket and the wait for its reply. A request
   * whose id is already in flight is refused before anything is sent, so the agent never runs it and
   * its reply cannot answer the first one.
   */
  begin(request: RelayRequest): { ok: true; frame: string; reply: Promise<RelayReply> } | { ok: false; answer: JsonAnswer } {
    if (this.pending.has(request.id)) return { ok: false, answer: errorResponse('duplicate') }
    const reply = this.pending.add(request.id, requestTimeoutMs(request))
    return { ok: true, frame: JSON.stringify({ type: 'request', request }), reply }
  }

  /** The socket went away (closed, or replaced by a newer connect): fail what was sent down it. */
  reset(reason: 'replaced' | 'closed'): void {
    this.chunks.clear()
    this.pending.failAll(reason)
  }
}
