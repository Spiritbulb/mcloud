// apps/web/lib/server-agent/agent-transport.ts
// One signed request to a server's agent, carried through the relay Worker (agents dial out to it, so
// the platform never connects to a server directly). The request is signed exactly as before; the
// relay carries it as an envelope and the agent signs its reply, which is verified here against the
// certificate pinned at enrolment, so the relay cannot forge or alter an answer.
// Server-only in practice (it holds the signing key); no `server-only` import so tests can run it
// against relay-standin.ts.
import { randomUUID, type KeyObject } from 'node:crypto'
import { parseRelayReply, verifyReply } from '@mcloud/agent-protocol/relay'
import type { RelayRequest } from '@mcloud/agent-protocol/relay'
import { signAgentRequest } from './agent-signing'
import { AgentError, type AgentErrorCode } from './types'

export type AgentTarget = {
  /** The relay's base URL, no trailing slash (`relayUrl()`). Plain http is accepted only for loopback, so tests work. */
  relayUrl: string
  /** SERVER_AGENT_RELAY_SECRET, sent as `x-relay-secret`. */
  relaySecret: string
  /** PEM of the agent's own certificate, captured at enrolment; the agent's replies must verify against it. */
  certPem: string
}

export type AgentRequestContext = { serverUuid: string; key: KeyObject }

export type AgentRequestOptions = { body?: unknown; timeoutMs?: number }

const DEFAULT_TIMEOUT_MS = 15_000
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024
const MAX_MESSAGE_CHARS = 300
/** The most JSON a request may carry, so the relay's frame to the agent (base64 plus envelope) stays under 1 MiB. */
export const MAX_REQUEST_BODY_BYTES = 512 * 1024
/** The relay gets this much longer than the agent, so its own 504 arrives before our abort. */
const RELAY_GRACE_MS = 2000

const CODES: readonly AgentErrorCode[] = ['unauthorized', 'not_found', 'invalid', 'conflict', 'docker_unavailable', 'internal']

const UNREACHABLE = "Couldn't reach the server's agent. If the server was only just started, give it a minute."
const TIMEOUT = "The server's agent took too long to answer."

function isLoopback(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname === '::1'
}

function codeForStatus(status: number): AgentErrorCode {
  if (status === 401 || status === 403) return 'unauthorized'
  if (status === 404) return 'not_found'
  if (status === 400 || status === 422) return 'invalid'
  if (status === 409) return 'conflict'
  return 'internal'
}

function fallbackMessage(code: AgentErrorCode): string {
  switch (code) {
    case 'unauthorized': return "The server's agent did not accept this request."
    case 'not_found': return 'That was not found on the server.'
    case 'invalid': return "The server's agent could not use that request."
    case 'conflict': return 'That conflicts with something already on the server.'
    case 'docker_unavailable': return 'Docker is not running on this server.'
    default: return "The server's agent hit a problem. Try again in a moment."
  }
}

export async function agentRequest<T>(
  target: AgentTarget,
  ctx: AgentRequestContext,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  opts: AgentRequestOptions = {},
): Promise<T> {
  let relay: URL
  let agentUrl: URL
  try {
    relay = new URL(`/v1/servers/${encodeURIComponent(ctx.serverUuid)}/request`, target.relayUrl)
    agentUrl = new URL(path, 'http://agent.invalid')
  } catch {
    throw new AgentError('not_configured', 'The server panel relay address is not valid.')
  }
  if (!target.relaySecret || !target.certPem) throw new AgentError('not_configured', 'The server panel is not set up on this platform yet.')
  if (!(relay.protocol === 'https:' || (relay.protocol === 'http:' && isLoopback(relay.hostname)))) {
    throw new AgentError('not_configured', 'The server panel relay must be reached over HTTPS.')
  }

  const body = opts.body === undefined ? '' : JSON.stringify(opts.body)
  if (Buffer.byteLength(body, 'utf8') > MAX_REQUEST_BODY_BYTES) {
    throw new AgentError('invalid', 'That is too much to send to the server at once. Make it smaller and try again.')
  }
  const agentPath = agentUrl.pathname + agentUrl.search
  const signed = signAgentRequest(ctx.key, { serverUuid: ctx.serverUuid, method, path: agentPath, body })
  const headers: Record<string, string> = { ...signed, accept: 'application/json', 'user-agent': 'mcloud-web' }
  if (body) headers['content-type'] = 'application/json'

  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const envelope: RelayRequest = {
    id: randomUUID(),
    method,
    path: agentPath,
    headers,
    body: Buffer.from(body, 'utf8').toString('base64'),
    timeoutMs,
  }

  let res: Response
  try {
    res = await fetch(relay, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-relay-secret': target.relaySecret },
      body: JSON.stringify(envelope),
      signal: AbortSignal.timeout(timeoutMs + RELAY_GRACE_MS),
      redirect: 'error',
    })
  } catch (e) {
    if (e instanceof Error && e.name === 'TimeoutError') throw new AgentError('timeout', TIMEOUT)
    throw new AgentError('unreachable', UNREACHABLE)
  }

  if (res.status !== 200) return relayFailure(res, ctx.serverUuid)

  let reply
  try {
    const text = await res.text()
    // Base64 inflates by a third; anything much beyond the cap is refused before it is parsed.
    if (text.length > Math.ceil((MAX_RESPONSE_BYTES * 4) / 3) + 4096) throw new AgentError('internal', "The server's agent sent more data than expected.")
    reply = parseRelayReply(JSON.parse(text))
  } catch (e) {
    if (e instanceof AgentError) throw e
    reply = null
  }
  if (!reply || reply.id !== envelope.id) {
    console.error('[server-agent] bad reply from relay', ctx.serverUuid)
    throw new AgentError('unreachable', UNREACHABLE)
  }
  if (Math.floor((reply.body.length * 3) / 4) > MAX_RESPONSE_BYTES) throw new AgentError('internal', "The server's agent sent more data than expected.")
  if (!verifyReply(target.certPem, ctx.serverUuid, signed['x-mcloud-nonce'], reply)) {
    console.error('[server-agent] reply signature check failed', ctx.serverUuid)
    throw new AgentError('unreachable', UNREACHABLE)
  }

  const status = reply.status
  const text = Buffer.from(reply.body, 'base64').toString('utf8')
  let parsed: unknown = undefined
  if (text) {
    try {
      parsed = JSON.parse(text)
    } catch {
      if (status >= 200 && status < 300) throw new AgentError('internal', "The server's agent sent a reply that could not be read.")
    }
  }
  if (status >= 200 && status < 300) return parsed as T
  const err = (parsed as { error?: { code?: unknown; message?: unknown } } | undefined)?.error
  const code = CODES.includes(err?.code as AgentErrorCode) ? (err!.code as AgentErrorCode) : codeForStatus(status)
  const message = typeof err?.message === 'string' && err.message ? err.message.slice(0, MAX_MESSAGE_CHARS) : fallbackMessage(code)
  throw new AgentError(code, message, status)
}

/** The relay itself answered with an error (no agent connected, timeout, misconfiguration...). */
async function relayFailure(res: Response, serverUuid: string): Promise<never> {
  let relayCode = ''
  try {
    relayCode = String(((await res.json()) as { code?: unknown }).code ?? '')
  } catch {
    // not JSON; the status is enough
  }
  if (res.status === 503) throw new AgentError('unreachable', UNREACHABLE)
  if (res.status === 504) throw new AgentError('timeout', TIMEOUT)
  if (res.status === 401) {
    console.error('[server-agent] the relay refused the platform secret for server', serverUuid)
    throw new AgentError('not_configured', 'The server panel is not set up on this platform yet.')
  }
  console.error('[server-agent] relay error', res.status, relayCode, serverUuid)
  throw new AgentError('unreachable', UNREACHABLE)
}

/**
 * Tells the relay the platform removed this server (`POST /v1/servers/<id>/disconnect`): it closes the
 * agent's socket and forgets its certificate, so the agent's reconnect gets `410 removed` and stops.
 * Throws when the relay does not answer 204; callers treat it as best effort.
 */
export async function relayDisconnect(relayUrl: string, relaySecret: string, serverUuid: string): Promise<void> {
  const url = new URL(`/v1/servers/${encodeURIComponent(serverUuid)}/disconnect`, relayUrl)
  if (!(url.protocol === 'https:' || (url.protocol === 'http:' && isLoopback(url.hostname)))) throw new Error('relay must be https')
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'x-relay-secret': relaySecret, 'user-agent': 'mcloud-web' },
    signal: AbortSignal.timeout(10_000),
    redirect: 'error',
  })
  await res.body?.cancel()
  if (res.status !== 204) throw new Error(`relay answered ${res.status}`)
}
