// apps/web/lib/server-agent/agent-transport.ts
// One signed HTTP request to a server's agent. Server-only in practice (it holds the signing key);
// it has no `server-only` import so agent-transport.test.ts can run it against a local fake agent.
import http from 'node:http'
import https from 'node:https'
import type { KeyObject } from 'node:crypto'
import { signAgentRequest } from './agent-signing'
import { AgentError, type AgentErrorCode } from './types'

export type AgentTarget = {
  /** `https://<ip>:<port>`. Plain http is accepted only for loopback, so tests and local fakes work. */
  baseUrl: string
  /**
   * PEM of the agent's own certificate, captured when the server was enrolled. When set it is the
   * only certificate trusted for this server, which is how a self-signed agent certificate is
   * verified without turning certificate checks off.
   */
  caPem?: string
}

export type AgentRequestContext = { serverUuid: string; key: KeyObject }

export type AgentRequestOptions = { body?: unknown; timeoutMs?: number }

const DEFAULT_TIMEOUT_MS = 15_000
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024
const MAX_MESSAGE_CHARS = 300

const CODES: readonly AgentErrorCode[] = ['unauthorized', 'not_found', 'invalid', 'conflict', 'docker_unavailable', 'internal']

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
  let url: URL
  try {
    url = new URL(path, target.baseUrl)
  } catch {
    throw new AgentError('not_configured', "This server's agent address is not valid.")
  }
  const secure = url.protocol === 'https:'
  if (!secure && !(url.protocol === 'http:' && isLoopback(url.hostname))) {
    throw new AgentError('not_configured', 'The server agent must be reached over HTTPS.')
  }

  const body = opts.body === undefined ? '' : JSON.stringify(opts.body)
  const signed = signAgentRequest(ctx.key, { serverUuid: ctx.serverUuid, method, path: url.pathname + url.search, body })
  const headers: Record<string, string | number> = {
    ...signed,
    accept: 'application/json',
    'user-agent': 'mcloud-web',
  }
  if (body) {
    headers['content-type'] = 'application/json'
    headers['content-length'] = Buffer.byteLength(body)
  }

  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const requestOptions: https.RequestOptions = { method, headers, hostname: url.hostname, port: url.port || undefined, path: url.pathname + url.search }
  if (secure && target.caPem) {
    requestOptions.ca = target.caPem
    // The certificate is trusted by identity (it is the only one in `ca`), and agents are reached by IP.
    requestOptions.checkServerIdentity = () => undefined
  }

  return new Promise<T>((resolve, reject) => {
    const req = (secure ? https : http).request(requestOptions, (res) => {
      const chunks: Buffer[] = []
      let size = 0
      res.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > MAX_RESPONSE_BYTES) {
          req.destroy(new AgentError('internal', "The server's agent sent more data than expected."))
          return
        }
        chunks.push(chunk)
      })
      res.on('end', () => {
        const status = res.statusCode ?? 0
        const text = Buffer.concat(chunks).toString('utf8')
        let parsed: unknown = undefined
        if (text) {
          try {
            parsed = JSON.parse(text)
          } catch {
            if (status >= 200 && status < 300) return reject(new AgentError('internal', "The server's agent sent a reply that could not be read."))
          }
        }
        if (status >= 200 && status < 300) return resolve(parsed as T)
        const err = (parsed as { error?: { code?: unknown; message?: unknown } } | undefined)?.error
        const code = CODES.includes(err?.code as AgentErrorCode) ? (err!.code as AgentErrorCode) : codeForStatus(status)
        const message = typeof err?.message === 'string' && err.message ? err.message.slice(0, MAX_MESSAGE_CHARS) : fallbackMessage(code)
        reject(new AgentError(code, message, status))
      })
      res.on('error', (e) => reject(toAgentError(e)))
    })
    req.setTimeout(timeoutMs, () => req.destroy(new AgentError('timeout', "The server's agent took too long to answer.")))
    req.on('error', (e) => reject(toAgentError(e)))
    if (body) req.write(body)
    req.end()
  })
}

function toAgentError(e: unknown): AgentError {
  if (e instanceof AgentError) return e
  return new AgentError('unreachable', "Couldn't reach the server's agent. If the server was only just started, give it a minute.")
}
