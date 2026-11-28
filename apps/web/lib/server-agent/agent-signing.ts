// apps/web/lib/server-agent/agent-signing.ts
// Signing and verifying requests between the platform and a server's agent
// (docs/server-agent.md, "Authentication"). Uses node:crypto, so server code only.
import { createHash, createPublicKey, randomBytes, sign, verify, type KeyObject } from 'node:crypto'

// ---- Request signing (see docs/server-agent.md, "Authentication") ----

export const AGENT_PROTOCOL = 'mcloud-agent-v1'
export const MAX_CLOCK_SKEW_SECONDS = 60

export type SignedParts = {
  serverUuid: string
  /** Unix seconds. */
  timestamp: number
  nonce: string
  method: string
  /** Path and query string exactly as sent, for example "/v1/containers?tail=50". */
  path: string
  /** The raw request body, or an empty string. */
  body: string
}

export function canonicalRequest(p: SignedParts): string {
  const bodyHash = createHash('sha256').update(p.body).digest('hex')
  return [AGENT_PROTOCOL, p.serverUuid, String(p.timestamp), p.nonce, p.method.toUpperCase(), p.path, bodyHash].join('\n')
}

export type AgentAuthHeaders = {
  'x-mcloud-server': string
  'x-mcloud-timestamp': string
  'x-mcloud-nonce': string
  'x-mcloud-signature': string
}

export function signAgentRequest(
  privateKey: KeyObject,
  parts: Omit<SignedParts, 'timestamp' | 'nonce'> & { now?: number; nonce?: string },
): AgentAuthHeaders {
  const timestamp = Math.floor((parts.now ?? Date.now()) / 1000)
  const nonce = parts.nonce ?? randomBytes(16).toString('hex')
  const signature = sign(null, Buffer.from(canonicalRequest({ ...parts, timestamp, nonce })), privateKey)
  return {
    'x-mcloud-server': parts.serverUuid,
    'x-mcloud-timestamp': String(timestamp),
    'x-mcloud-nonce': nonce,
    'x-mcloud-signature': signature.toString('base64url'),
  }
}

export type VerifyResult = { ok: true } | { ok: false; reason: 'bad_headers' | 'wrong_server' | 'stale' | 'bad_signature' }

/**
 * Reference verifier for the agent side. The real agent may be written in anything; this exists so
 * the contract is executable (the tests sign with one and verify with the other) and so a fake
 * agent, such as Reverb's, can reuse it. It does not track nonces: the agent must remember the
 * nonces it saw inside the skew window and refuse repeats.
 */
export function verifyAgentRequest(
  publicKey: KeyObject | string,
  expectedServerUuid: string,
  headers: Partial<Record<keyof AgentAuthHeaders, string | undefined>>,
  req: { method: string; path: string; body: string },
  now: number = Date.now(),
): VerifyResult {
  const serverUuid = headers['x-mcloud-server']
  const ts = headers['x-mcloud-timestamp']
  const nonce = headers['x-mcloud-nonce']
  const sig = headers['x-mcloud-signature']
  if (!serverUuid || !ts || !nonce || !sig || !/^\d{1,12}$/.test(ts) || !/^[A-Za-z0-9]{16,64}$/.test(nonce)) {
    return { ok: false, reason: 'bad_headers' }
  }
  if (serverUuid !== expectedServerUuid) return { ok: false, reason: 'wrong_server' }
  const timestamp = Number(ts)
  if (Math.abs(Math.floor(now / 1000) - timestamp) > MAX_CLOCK_SKEW_SECONDS) return { ok: false, reason: 'stale' }
  const key = typeof publicKey === 'string' ? createPublicKey(publicKey) : publicKey
  const good = verify(null, Buffer.from(canonicalRequest({ serverUuid, timestamp, nonce, ...req })), key, Buffer.from(sig, 'base64url'))
  return good ? { ok: true } : { ok: false, reason: 'bad_signature' }
}
