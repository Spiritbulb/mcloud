// apps/web/lib/server-agent/enrolment-logic.ts
// Pure enrolment rules: the one-time token, request validation, the keys an agent trusts, and
// whether a server's panel is on. No I/O here; the database half is enrolment-db.ts.
import { createHash, createPrivateKey, createPublicKey, randomBytes, X509Certificate } from 'node:crypto'
import type { EnrolRequest } from '@mcloud/agent-protocol/types'

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/
const MAX_CERT_BYTES = 8 * 1024
const VERSION_RE = /^[0-9A-Za-z.+_-]{1,32}$/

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
  if (typeof version !== 'string' || !VERSION_RE.test(version)) return null
  return { token, certPem, version }
}

const CERT_RE = /^\s*-----BEGIN CERTIFICATE-----\r?\n[A-Za-z0-9+/=\r\n]+-----END CERTIFICATE-----\s*$/

/**
 * The input must be exactly one certificate block (no keys, chains or surrounding text) that
 * parses as X.509. Returns Node's clean re-encoding, which is what gets stored, or null.
 */
export function normaliseCertificate(pem: string): string | null {
  if (!CERT_RE.test(pem)) return null
  try {
    return new X509Certificate(pem).toString()
  } catch {
    return null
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
    .flatMap((p) => {
      try {
        const k = createPublicKey(p)
        if (k.asymmetricKeyType !== 'ed25519') return []
        return [k.export({ type: 'spki', format: 'pem' }).toString()]
      } catch {
        return []
      }
    })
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

/**
 * Whether to tell the person the panel isn't available for this server. Only worth saying when the
 * platform could have installed an agent (install configured, or mock mode); otherwise every server
 * would carry the notice, so the overview says nothing, as it did before the agent existed.
 * `installing` has its own message and is not covered here.
 */
export function showUnavailableNotice(availability: PanelAvailability, installConfigured: boolean): boolean {
  return availability === 'none' && installConfigured
}

/**
 * Reads a request body as text, stopping as soon as it passes `maxBytes` (null then). Unlike
 * `request.text()` it does not buffer a chunked body of any size. A missing body is ''.
 */
export async function readBodyLimited(body: ReadableStream<Uint8Array> | null, maxBytes: number): Promise<string | null> {
  if (!body) return ''
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined)
      return null
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks).toString('utf8')
}

export type RelayCertAnswer = { status: 'ok'; certPem: string } | { status: 'removed' } | { status: 'not_enrolled' }

/**
 * What the relay's cert route answers for a server row on this backend. `removed` (the relay's 410,
 * which stops the agent for good) is an absent row, or a cloud server that is gone. An own row is never
 * removed by its lifecycle: only Remove from mcloud (which deletes the row) stops its agent, so an older
 * deployment marking it `gone` after a rollback cannot strand it.
 */
export function certAnswerFor(row: { kind: string | null; lifecycle: string | null; agent_cert_pem: string | null } | null): RelayCertAnswer {
  if (!row) return { status: 'removed' }
  if (row.kind !== 'own' && row.lifecycle === 'gone') return { status: 'removed' }
  if (!row.agent_cert_pem) return { status: 'not_enrolled' }
  return { status: 'ok', certPem: row.agent_cert_pem }
}
