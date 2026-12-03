// packages/agent-protocol/src/relay.ts
// Signatures for the agent relay: the agent proves its pinned key when it connects, and signs every
// reply so the platform knows the bytes came from the agent and not the relay in between. Uses
// node:crypto, so server code only; the relay Worker imports ./relay-wire instead.
import { createHash, createPublicKey, verify } from 'node:crypto'
import { MAX_CLOCK_SKEW_SECONDS } from './signing'
import { REPLY_PROTOCOL, connectCanonical, type RelayReply } from './relay-wire'

export * from './relay-wire'

/**
 * Verifies the headers of an agent's `/v1/connect` upgrade against its pinned certificate (or public
 * key) PEM. `server`, `timestamp` and `signature` are x-mcloud-server, x-mcloud-agent-timestamp and
 * x-mcloud-agent-signature.
 */
export function verifyConnect(
  certPem: string,
  h: { server?: string | null; timestamp?: string | null; signature?: string | null },
  now: number = Date.now(),
): { ok: true; serverId: string } | { ok: false } {
  const server = h.server ?? ''
  const ts = h.timestamp ?? ''
  const sig = h.signature ?? ''
  if (!server || !/^\d{1,12}$/.test(ts) || !sig) return { ok: false }
  if (Math.abs(Math.floor(now / 1000) - Number(ts)) > MAX_CLOCK_SKEW_SECONDS) return { ok: false }
  try {
    const good = verify('sha256', Buffer.from(connectCanonical(server, Number(ts))), createPublicKey(certPem), Buffer.from(sig, 'base64url'))
    return good ? { ok: true, serverId: server } : { ok: false }
  } catch {
    return { ok: false }
  }
}

export function replyCanonical(serverId: string, nonce: string, status: number, body: Uint8Array): string {
  return [REPLY_PROTOCOL, serverId, nonce, String(status), createHash('sha256').update(body).digest('hex')].join('\n')
}

/** `nonce` is the x-mcloud-nonce of the request this reply answers; binding it stops a replayed reply. */
export function verifyReply(certPem: string, serverId: string, nonce: string, reply: RelayReply): boolean {
  if (!reply.signature) return false
  try {
    const canonical = replyCanonical(serverId, nonce, reply.status, Buffer.from(reply.body, 'base64'))
    return verify('sha256', Buffer.from(canonical), createPublicKey(certPem), Buffer.from(reply.signature, 'base64url'))
  } catch {
    return false
  }
}

const VECTOR_KEY_PEM = '-----BEGIN PUBLIC KEY-----\nMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEqW/H3TuzoxEhrFFENvqZ2VplzqxL\nIVkQPzGLq18sK6AD2vTUY9KDiKhBJza4XDG8momvGBYy0kllVj1f9Oy34w==\n-----END PUBLIC KEY-----\n'

/** One connect signed once with a fixed P-256 key (ECDSA signatures are random, so it is stored, not regenerated). */
export const CONNECT_VECTOR = {
  publicKeyPem: VECTOR_KEY_PEM,
  serverId: '00aa11bb-2222-4333-8444-555566667777',
  timestamp: 1796202000,
  canonical: '',
  signature: 'MEUCIQDf17XrO8MU9KY-D8coVWJgNF3EaM3OPbf07IZxU76H8AIgahdM-95mgTIBkyBsanN_4JFzfgbtJQWK_yVHT16jwew',
}
CONNECT_VECTOR.canonical = connectCanonical(CONNECT_VECTOR.serverId, CONNECT_VECTOR.timestamp)

/** One reply signed once with the same key. `body` is base64, as in a RelayReply. */
export const REPLY_VECTOR = {
  publicKeyPem: VECTOR_KEY_PEM,
  serverId: '00aa11bb-2222-4333-8444-555566667777',
  nonce: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6',
  status: 200,
  body: 'eyJvayI6dHJ1ZSwiY29udGFpbmVycyI6W119',
  canonical: '',
  signature: 'MEYCIQCMvPx1D22jIVqSSNALow1cjtugZQL0MRWBIdJ1JTS1-wIhAKBoVOilLyFqRv8kv0svZq36Ryp7PCzMHIA68VZOXRU4',
}
REPLY_VECTOR.canonical = replyCanonical(REPLY_VECTOR.serverId, REPLY_VECTOR.nonce, REPLY_VECTOR.status, Buffer.from(REPLY_VECTOR.body, 'base64'))
