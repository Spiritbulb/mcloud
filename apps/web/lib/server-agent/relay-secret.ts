// Secret gate for the agent relay Worker and the relay URL handed to agents.
import { timingSafeEqual } from 'node:crypto'

/** True when the request carries `x-relay-secret` equal to SERVER_AGENT_RELAY_SECRET. Fails closed when unset. */
export function requireRelaySecret(req: Request): boolean {
  const expected = process.env.SERVER_AGENT_RELAY_SECRET
  if (!expected) return false
  const given = req.headers.get('x-relay-secret')
  if (!given) return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

/** The relay's https URL without a trailing slash; null when unset, unparsable or not https. */
export function relayUrl(env: Record<string, string | undefined> = process.env): string | null {
  const raw = env.SERVER_AGENT_RELAY_URL
  if (!raw) return null
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return null
  }
  if (u.protocol !== 'https:') return null
  return raw.replace(/\/+$/, '')
}
