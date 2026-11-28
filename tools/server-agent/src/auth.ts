// Request authentication: Ed25519 signature (any trusted key) plus nonce replay protection.
import { MAX_CLOCK_SKEW_SECONDS, verifyAgentRequest, type AgentAuthHeaders } from '@mcloud/agent-protocol/signing'

type Req = { method: string; path: string; headers: Record<string, string | string[] | undefined>; body: string }

const HEADERS = ['x-mcloud-server', 'x-mcloud-timestamp', 'x-mcloud-nonce', 'x-mcloud-signature'] as const

export function createAuthenticator(opts: { serverUuid: string; publicKeys: string[]; now?: () => number }) {
  const seen = new Map<string, number>()
  const clock = opts.now ?? Date.now
  return (req: Req): boolean => {
    const now = clock()
    for (const [nonce, at] of seen) if (now - at > 2 * MAX_CLOCK_SKEW_SECONDS * 1000) seen.delete(nonce)
    const headers: Partial<Record<keyof AgentAuthHeaders, string>> = {}
    for (const h of HEADERS) {
      const v = req.headers[h]
      headers[h] = Array.isArray(v) ? v[0] : v
    }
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
}
