// Request authentication: Ed25519 signature (any trusted key) plus nonce replay protection.
import { MAX_CLOCK_SKEW_SECONDS, verifyAgentRequest, type AgentAuthHeaders } from '@mcloud/agent-protocol/signing'

type Headers = Record<string, string | string[] | undefined>
type Req = { method: string; path: string; headers: Headers; body: string }

const HEADERS = ['x-mcloud-server', 'x-mcloud-timestamp', 'x-mcloud-nonce', 'x-mcloud-signature'] as const

function pick(raw: Headers): Partial<Record<keyof AgentAuthHeaders, string>> {
  const headers: Partial<Record<keyof AgentAuthHeaders, string>> = {}
  for (const h of HEADERS) {
    const v = raw[h]
    headers[h] = Array.isArray(v) ? v[0] : v
  }
  return headers
}

export function createAuthenticator(opts: { serverUuid: string; publicKeys: string[]; now?: () => number }) {
  const seen = new Map<string, number>()
  const clock = opts.now ?? Date.now

  /**
   * The checks that need no body: every header present and well formed, this server, inside the
   * skew window. The handler runs it before reading the body, so an unsigned caller cannot make the
   * agent buffer a megabyte. Passing it proves nothing; the full check still runs afterwards.
   */
  const precheck = (raw: Headers): boolean => {
    const h = pick(raw)
    const ts = h['x-mcloud-timestamp']
    const nonce = h['x-mcloud-nonce']
    if (!h['x-mcloud-server'] || !ts || !nonce || !h['x-mcloud-signature']) return false
    if (!/^\d{1,12}$/.test(ts) || !/^[A-Za-z0-9]{16,64}$/.test(nonce)) return false
    if (h['x-mcloud-server'] !== opts.serverUuid) return false
    return Math.abs(Math.floor(clock() / 1000) - Number(ts)) <= MAX_CLOCK_SKEW_SECONDS
  }

  const verify = (req: Req): boolean => {
    const now = clock()
    for (const [nonce, at] of seen) if (now - at > 2 * MAX_CLOCK_SKEW_SECONDS * 1000) seen.delete(nonce)
    const headers = pick(req.headers)
    const nonce = headers['x-mcloud-nonce']
    if (!nonce || seen.has(nonce)) return false
    const parts = { method: req.method, path: req.path, body: req.body }
    let ok = false
    for (const key of opts.publicKeys) {
      try {
        if (verifyAgentRequest(key, opts.serverUuid, headers, parts, now).ok) {
          ok = true
          break
        }
      } catch {
        // an unusable key never authenticates anything
      }
    }
    if (ok) seen.set(nonce, now)
    return ok
  }
  return Object.assign(verify, { precheck })
}
