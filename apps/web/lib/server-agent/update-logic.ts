// apps/web/lib/server-agent/update-logic.ts
// When the platform offers an agent update. Pure. The pinned release (AGENT_RELEASE) is the only
// version ever offered, and only to an agent that lists `update` (it has the rollback script).
import { isNewerVersion, type AgentRelease } from '@mcloud/agent-protocol/update-offer'

type Reported = { version: string; features?: readonly string[] }

export function updateToOffer(agent: Reported, pinned: AgentRelease): AgentRelease | null {
  if (!/^[0-9a-f]{64}$/.test(pinned.sha256)) return null
  if (!agent.features?.includes('update')) return null
  return isNewerVersion(pinned.version, agent.version) ? pinned : null
}

export function canUpdateFromPanel(health: Reported | null, pinned: AgentRelease, canManage: boolean): boolean {
  return canManage && health !== null && updateToOffer(health, pinned) !== null
}
