// packages/agent-protocol/src/features.ts
import type { AgentFeature, AgentHealth } from './types'

export const ALL_FEATURES: readonly AgentFeature[] = ['stats', 'containers', 'apps', 'domains', 'firewall']

/**
 * Whether the agent offers a feature. A health reply without `features` is an older agent that does
 * everything; a missing reply (null/undefined) means the agent could not be asked, so nothing is offered.
 */
export function hasFeature(health: Pick<AgentHealth, 'features'> | null | undefined, f: AgentFeature): boolean {
  if (!health) return false
  return (health.features ?? ALL_FEATURES).includes(f)
}
