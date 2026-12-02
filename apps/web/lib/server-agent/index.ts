// apps/web/lib/server-agent/index.ts
// Entry point for the server panel's agent access: which mode we are in, the signing key, and
// `getAgentApi()`. Server-only: it reads secrets. See docs/server-agent.md.
import 'server-only'
import { createPrivateKey, type KeyObject } from 'node:crypto'
import { createAgentApi } from './agent-api'
import { createMockAgentApi } from './mock'
import { AgentError, type AgentApi } from './types'
import type { AgentTarget } from './agent-transport'
import { AGENT_PORT_DEFAULT } from '@mcloud/agent-protocol/validation'
import { getAgentRecord } from './enrolment-db'
import { panelAvailability, type PanelAvailability } from './enrolment-logic'

export type AgentMode = 'mock' | 'live'

/**
 * `SERVER_AGENT_MODE=mock` swaps in the in-memory agent (local development and staging). Anything
 * else is live. Never set mock in production: it shows invented servers.
 */
export function agentMode(): AgentMode {
  return process.env.SERVER_AGENT_MODE === 'mock' ? 'mock' : 'live'
}

/**
 * Whether this server's panel is on: the agent has enrolled (`on`), is still being installed
 * (`installing`) or was never asked for (`none`). Mock mode is always on and never reads the database.
 */
export async function getPanelAvailability(uuid: string): Promise<PanelAvailability> {
  if (agentMode() === 'mock') return 'on'
  return panelAvailability(await getAgentRecord(uuid), Date.now())
}

let cachedKey: KeyObject | null = null

/** `SERVER_AGENT_SIGNING_KEY`: an Ed25519 private key, PKCS#8 DER, base64. See docs/server-agent.md. */
export function loadSigningKey(): KeyObject {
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

/** Where a server's agent lives and which certificate it presents (pinned as the only CA). */
async function resolveAgentTarget(server: { uuid: string; ip?: string }): Promise<AgentTarget> {
  const rec = await getAgentRecord(server.uuid)
  if (!rec.certPem || !server.ip) throw new AgentError('not_configured', "The panel agent hasn't reported in from this server yet.")
  return { baseUrl: `https://${server.ip}:${AGENT_PORT_DEFAULT}`, caPem: rec.certPem }
}

export async function getAgentApi(server: { uuid: string; ip?: string }): Promise<AgentApi> {
  if (agentMode() === 'mock') return createMockAgentApi(server.uuid, server.ip)
  const key = loadSigningKey()
  const target = await resolveAgentTarget(server)
  return createAgentApi(target, { serverUuid: server.uuid, key })
}
