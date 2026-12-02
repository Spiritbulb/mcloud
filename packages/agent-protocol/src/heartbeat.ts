// packages/agent-protocol/src/heartbeat.ts
// The agent's heartbeat (docs/server-agent.md, "Heartbeat"): every 60 s the agent posts its status to
// the platform, signed with its TLS key, so the platform knows it is alive even when port 7443 cannot
// be reached. The platform verifies with the public key of the certificate it pinned at enrolment.
// Uses node:crypto, so server code only.
import { createHash, createPublicKey, verify } from 'node:crypto'
import { MAX_CLOCK_SKEW_SECONDS } from './signing'

export const HEARTBEAT_PROTOCOL = 'mcloud-agent-heartbeat-v1'

export type HeartbeatBody = {
  serverUuid: string
  version: string
  uptimeSeconds?: number
  docker?: { running: boolean }
  features?: string[]
}

export function heartbeatCanonical(serverUuid: string, timestamp: number, body: string): string {
  return [HEARTBEAT_PROTOCOL, serverUuid, String(timestamp), createHash('sha256').update(body).digest('hex')].join('\n')
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const VERSION = /^[0-9A-Za-z.+_-]{1,32}$/

export function parseHeartbeatBody(text: string): HeartbeatBody | null {
  let v: unknown
  try {
    v = JSON.parse(text)
  } catch {
    return null
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const b = v as Record<string, unknown>
  if (typeof b.serverUuid !== 'string' || !UUID.test(b.serverUuid)) return null
  if (typeof b.version !== 'string' || !VERSION.test(b.version)) return null
  return {
    serverUuid: b.serverUuid,
    version: b.version,
    ...(typeof b.uptimeSeconds === 'number' ? { uptimeSeconds: b.uptimeSeconds } : {}),
    ...(b.docker && typeof (b.docker as { running?: unknown }).running === 'boolean' ? { docker: { running: (b.docker as { running: boolean }).running } } : {}),
    ...(Array.isArray(b.features) && b.features.length <= 20 && b.features.every((f) => typeof f === 'string' && f.length <= 32)
      ? { features: b.features as string[] }
      : {}),
  }
}

/**
 * Verifies a heartbeat against the agent's public key (or its certificate PEM). `timestamp` and
 * `signature` are the x-mcloud-agent-timestamp and x-mcloud-agent-signature headers. A replay inside
 * the skew window only refreshes "last seen", so nonces are not tracked.
 */
export function verifyHeartbeat(
  keyOrCertPem: string,
  headers: { timestamp?: string | null; signature?: string | null },
  body: string,
  now: number = Date.now(),
): { ok: true; serverUuid: string; version: string; features: string[] } | { ok: false } {
  const ts = headers.timestamp ?? ''
  const sig = headers.signature ?? ''
  if (!/^\d{1,12}$/.test(ts) || !sig) return { ok: false }
  if (Math.abs(Math.floor(now / 1000) - Number(ts)) > MAX_CLOCK_SKEW_SECONDS) return { ok: false }
  const parsed = parseHeartbeatBody(body)
  if (!parsed) return { ok: false }
  try {
    const key = createPublicKey(keyOrCertPem)
    const good = verify('sha256', Buffer.from(heartbeatCanonical(parsed.serverUuid, Number(ts), body)), key, Buffer.from(sig, 'base64url'))
    return good ? { ok: true, serverUuid: parsed.serverUuid, version: parsed.version, features: parsed.features ?? [] } : { ok: false }
  } catch {
    return { ok: false }
  }
}

/** One heartbeat signed once with a fixed P-256 key (ECDSA signatures are random, so it is stored, not regenerated). */
export const HEARTBEAT_VECTOR = {
  publicKeyPem: '-----BEGIN PUBLIC KEY-----\nMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEJhyTgZILN82xSF2XveNNUL7iq6Gb\n76isSMGfi8qdMhEj5JkRqRmyETdoYequhqPAYOA+yRDGHS1DLsKt0vPF2Q==\n-----END PUBLIC KEY-----\n',
  serverUuid: '00aa11bb-2222-4333-8444-555566667777',
  timestamp: 1796202000,
  body: '{"serverUuid":"00aa11bb-2222-4333-8444-555566667777","version":"0.2.0","uptimeSeconds":3600,"docker":{"running":true}}',
  canonical: '',
  signature: 'MEUCIFdqkcII-BxPrEC-CvFNeeDHRblAs8Z6vVeweL0M6SFvAiEA8RPZhQYs9pIIrme1xv12X4EzwNE-_fabzcEjeZHZQ-Y',
}
HEARTBEAT_VECTOR.canonical = heartbeatCanonical(HEARTBEAT_VECTOR.serverUuid, HEARTBEAT_VECTOR.timestamp, HEARTBEAT_VECTOR.body)
