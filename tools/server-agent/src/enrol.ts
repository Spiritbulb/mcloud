// Enrolment client: trade the single-use token for the server uuid and platform keys.
import { createPublicKey } from 'node:crypto'
import type { EnrolRequest, EnrolResponse } from '@mcloud/agent-protocol/types'
import { createAuthenticator } from './auth'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type EnrolOpts = { platformUrl: string; token: string; certPem: string; version: string; fetch?: typeof fetch }

function isEd25519(pem: unknown): boolean {
  if (typeof pem !== 'string') return false
  try {
    return createPublicKey(pem).asymmetricKeyType === 'ed25519'
  } catch {
    return false
  }
}

export function parseEnrolResponse(v: unknown): EnrolResponse {
  const r = v as Partial<EnrolResponse> | null
  if (
    !r ||
    typeof r.serverUuid !== 'string' ||
    !UUID.test(r.serverUuid) ||
    !Array.isArray(r.publicKeys) ||
    r.publicKeys.length === 0 ||
    !r.publicKeys.every(isEd25519)
  ) {
    throw new Error('enrolment response was malformed')
  }
  return { serverUuid: r.serverUuid, publicKeys: r.publicKeys }
}

// Error messages carry the HTTP status at most: never the token or the response body.
export async function enrolOnce(opts: EnrolOpts): Promise<EnrolResponse> {
  let url: URL
  try {
    url = new URL('/api/agent/enrol', opts.platformUrl)
  } catch {
    throw new Error('platformUrl is not a valid URL')
  }
  if (url.protocol !== 'https:') throw new Error('platformUrl must use https')
  const body: EnrolRequest = { token: opts.token, certPem: opts.certPem, version: opts.version }
  let res: Response
  try {
    res = await (opts.fetch ?? fetch)(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      // A redirect would re-send the token to wherever Location points.
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    })
  } catch {
    throw new Error('could not reach the platform')
  }
  if (res.status === 401) {
    throw new Error(
      'the platform refused the enrolment token (already used or expired); a new token is needed in /var/lib/mcloud/agent/config.json',
    )
  }
  if (!res.ok) throw new Error(`enrolment refused with HTTP ${res.status}`)
  let json: unknown
  try {
    json = await res.json()
  } catch {
    throw new Error('enrolment response was malformed')
  }
  return parseEnrolResponse(json)
}

export async function enrolUntilDone(
  opts: EnrolOpts & {
    sleep(ms: number): Promise<void>
    log(msg: string): void
    /** Current token, re-read before each attempt so a fresh one is picked up. */
    readToken?(): string | undefined
  },
): Promise<EnrolResponse> {
  let delay = 5_000
  for (;;) {
    try {
      return await enrolOnce({ ...opts, token: opts.readToken?.() || opts.token })
    } catch (err) {
      opts.log(`${(err as Error).message}; retrying in ${delay / 1000}s`)
      await opts.sleep(delay)
      delay = Math.min(delay * 2, 300_000)
    }
  }
}

/** The authenticator to install once the platform's keys are known. */
export function authFromEnrolment(r: { serverUuid: string; publicKeys: string[] }) {
  return createAuthenticator({ serverUuid: r.serverUuid, publicKeys: r.publicKeys })
}
