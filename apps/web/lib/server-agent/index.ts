// apps/web/lib/server-agent/index.ts
// Entry point for the server panel's agent access: which mode we are in, the signing key, and
// `getAgentApi()`. Server-only: it reads secrets. See docs/server-agent.md.
import 'server-only'
import { createPrivateKey, type KeyObject } from 'node:crypto'
import { createAgentApi } from './agent-api'
import { createMockAgentApi } from './mock'
import { AgentError, type AgentApi } from './types'
import type { AgentTarget } from './agent-transport'

export type AgentMode = 'mock' | 'live'

/**
 * `SERVER_AGENT_MODE=mock` swaps in the in-memory agent (local development and staging). Anything
 * else is live. Never set mock in production: it shows invented servers.
 */
export function agentMode(): AgentMode {
  return process.env.SERVER_AGENT_MODE === 'mock' ? 'mock' : 'live'
}

/**
 * Whether the panel tabs (apps, domains, network) are offered at all.
 * Live mode stays off until `resolveAgentTarget` below can tell where a server's agent is, so
 * customers never see a panel that cannot connect. Flip it when enrolment ships.
 */
export function isPanelEnabled(): boolean {
  return agentMode() === 'mock'
}

let cachedKey: KeyObject | null = null

/** `SERVER_AGENT_SIGNING_KEY`: an Ed25519 private key, PKCS#8 DER, base64. See docs/server-agent.md. */
function loadSigningKey(): KeyObject {
  if (cachedKey) return cachedKey
  const raw = process.env.SERVER_AGENT_SIGNING_KEY
  if (!raw) throw new AgentError('not_configured', 'The server panel is not set up on this platform yet.')
  try {
    const key = createPrivateKey({ key: Buffer.from(raw, 'base64'), format: 'der', type: 'pkcs8' })
    if (key.asymmetricKeyType !== 'ed25519') throw new Error('not ed25519')
    return (cachedKey = key)
  } catch {
    throw new AgentError('not_configured', 'The platform key for server agents is not valid.')
  }
}

/**
 * Where a server's agent lives and which certificate it presents. Not built yet: it needs the
 * enrolment step in docs/server-agent.md (the agent reports its certificate once, when the server
 * is created), and will take the server's uuid and IP then. Until then live mode refuses, and
 * `isPanelEnabled()` keeps the tabs hidden.
 */
async function resolveAgentTarget(): Promise<AgentTarget> {
  throw new AgentError('not_configured', 'The panel is not available for this server yet.')
}

export async function getAgentApi(server: { uuid: string; ip?: string }): Promise<AgentApi> {
  if (agentMode() === 'mock') return createMockAgentApi(server.uuid, server.ip)
  const key = loadSigningKey()
  const target = await resolveAgentTarget()
  return createAgentApi(target, { serverUuid: server.uuid, key })
}
