// apps/web/lib/server-agent/enrolment-logic.ts
// Pure enrolment rules: the one-time token, request validation, the keys an agent trusts, and
// whether a server's panel is on. No I/O here; the database half is enrolment-db.ts.
import { createHash, createPrivateKey, createPublicKey, randomBytes, X509Certificate } from 'node:crypto'
import type { EnrolRequest } from '@mcloud/agent-protocol/types'

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/
const MAX_CERT_BYTES = 8 * 1024
const MAX_VERSION = 32

/** 32 random bytes as base64url (43 characters). Only its hash is ever stored. */
export function newEnrolToken(): string {
  return randomBytes(32).toString('base64url')
}

export function hashEnrolToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function parseEnrolRequest(body: unknown): EnrolRequest | null {
  if (!body || typeof body !== 'object') return null
  const { token, certPem, version } = body as Record<string, unknown>
  if (typeof token !== 'string' || !TOKEN_RE.test(token)) return null
  if (typeof certPem !== 'string' || certPem.length === 0 || Buffer.byteLength(certPem) > MAX_CERT_BYTES) return null
  if (typeof version !== 'string' || version.length === 0 || version.length > MAX_VERSION) return null
  return { token, certPem, version }
}

/** Exactly one certificate block that parses as X.509 (so no keys, no chains, no junk). */
export function isSingleCertificate(pem: string): boolean {
  if ((pem.match(/-----BEGIN CERTIFICATE-----/g) ?? []).length !== 1) return false
  try {
    new X509Certificate(pem)
    return true
  } catch {
    return false
  }
}

/**
 * The public keys an agent should accept requests from: the one derived from the signing key,
 * then any extra PEMs (separated by blank lines) kept so a key can be rotated. Empty when no
 * valid signing key is configured, which means enrolment is not set up.
 */
export function platformPublicKeys(env: {
  SERVER_AGENT_SIGNING_KEY?: string
  SERVER_AGENT_EXTRA_PUBLIC_KEYS?: string
  [other: string]: string | undefined
}): string[] {
  if (!env.SERVER_AGENT_SIGNING_KEY) return []
  let primary: string
  try {
    const key = createPrivateKey({ key: Buffer.from(env.SERVER_AGENT_SIGNING_KEY, 'base64'), format: 'der', type: 'pkcs8' })
    if (key.asymmetricKeyType !== 'ed25519') return []
    primary = createPublicKey(key).export({ type: 'spki', format: 'pem' }).toString()
  } catch {
    return []
  }
  const extras = (env.SERVER_AGENT_EXTRA_PUBLIC_KEYS ?? '')
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0)
    .map((p) => p + '\n')
  return [primary, ...extras]
}

export type PanelAvailability = 'on' | 'installing' | 'none'

export function panelAvailability(
  rec: { enrolledAt: string | null; pendingUntil: string | null },
  now: number,
): PanelAvailability {
  if (rec.enrolledAt) return 'on'
  if (rec.pendingUntil && Date.parse(rec.pendingUntil) > now) return 'installing'
  return 'none'
}
