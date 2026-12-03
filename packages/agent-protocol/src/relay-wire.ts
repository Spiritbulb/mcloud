// packages/agent-protocol/src/relay-wire.ts
// The relay's wire format (docs/superpowers/specs/2026-12-03-agent-relay-design.md): the envelopes the
// platform, the relay Worker and the agent pass to each other, and the connect canonical string.
// No node: imports, so the Cloudflare Worker can use it. The signature checks are in ./relay.

export const CONNECT_PROTOCOL = 'mcloud-agent-connect-v1'
export const REPLY_PROTOCOL = 'mcloud-agent-reply-v1'

export type RelayMethod = 'GET' | 'POST' | 'PUT' | 'DELETE'

/** The platform's v1 request, carried to the agent. `body` is base64. */
export type RelayRequest = {
  id: string
  method: RelayMethod
  path: string
  headers: Record<string, string>
  body: string
  timeoutMs: number
}

/** The agent's answer. `body` is base64; `signature` is base64url, see `replyCanonical` in ./relay. */
export type RelayReply = {
  id: string
  status: number
  body: string
  signature: string
}

export type RelayFrame =
  | { type: 'request'; request: RelayRequest }
  | { type: 'reply'; reply: RelayReply }
  | { type: 'chunk'; id: string; seq: number; last: boolean; data: string }
  | { type: 'ping' }
  | { type: 'pong' }

export function connectCanonical(serverId: string, timestamp: number): string {
  return [CONNECT_PROTOCOL, serverId, String(timestamp)].join('\n')
}

const METHODS = new Set(['GET', 'POST', 'PUT', 'DELETE'])

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

export function parseRelayRequest(v: unknown): RelayRequest | null {
  if (!isRecord(v)) return null
  const { id, method, path, headers, body, timeoutMs } = v
  if (typeof id !== 'string' || !id) return null
  if (typeof method !== 'string' || !METHODS.has(method)) return null
  if (typeof path !== 'string' || !path.startsWith('/v1/')) return null
  if (!isRecord(headers) || !Object.values(headers).every((h) => typeof h === 'string')) return null
  if (typeof body !== 'string') return null
  if (typeof timeoutMs !== 'number' || !Number.isInteger(timeoutMs) || timeoutMs <= 0) return null
  return { id, method: method as RelayMethod, path, headers: headers as Record<string, string>, body, timeoutMs }
}

export function parseRelayReply(v: unknown): RelayReply | null {
  if (!isRecord(v)) return null
  const { id, status, body, signature } = v
  if (typeof id !== 'string' || !id) return null
  if (typeof status !== 'number' || !Number.isInteger(status) || status < 100 || status > 599) return null
  if (typeof body !== 'string' || typeof signature !== 'string') return null
  return { id, status, body, signature }
}
