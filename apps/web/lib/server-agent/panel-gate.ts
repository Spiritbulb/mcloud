// apps/web/lib/server-agent/panel-gate.ts
// Which panel tabs a server's agent can back. Pure: the pages pass in the agent's health reply.
import { hasFeature } from '@mcloud/agent-protocol/features'
import type { AgentHealth } from './types'

export type PanelTabs = { apps: boolean; network: boolean }

/** `null` means the agent could not be asked, so no tab is offered. */
export function panelTabs(health: AgentHealth | null): PanelTabs {
  return {
    apps: hasFeature(health, 'containers') || hasFeature(health, 'apps'),
    network: hasFeature(health, 'domains') || hasFeature(health, 'firewall'),
  }
}
