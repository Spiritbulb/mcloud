// apps/web/app/(merchant)/org/[orgSlug]/servers/[uuid]/network-data.ts
// What the Domains and Firewall pages show: the agent's real lists when it backs the section, the
// mock agent's lists when the section is sample (panel-gate.ts).
import 'server-only'
import { hasFeature } from '@mcloud/agent-protocol/features'
import { createMockAgentApi } from '@/lib/server-agent/mock'
import { AgentError, type AgentContainer, type AgentDomain, type FirewallRule } from '@/lib/server-agent/types'
import type { ServerPanel } from '@/lib/server-panel-page'
import type { SectionSource } from '@/lib/server-agent/panel-gate'

export type NetworkData = { domains: AgentDomain[]; containers: AgentContainer[]; rules: FirewallRule[] }

export async function loadNetworkData(panel: ServerPanel, source: SectionSource): Promise<{ data: NetworkData } | { error: string }> {
    const live = source === 'live'
    const api = live ? panel.api : createMockAgentApi(panel.uuid, panel.ip)
    if (!api) return { error: panel.agentError ?? 'Start the server to manage its domains and firewall.' }
    const has = (f: 'domains' | 'containers' | 'firewall') => !live || hasFeature(panel.health, f)
    try {
        const [domains, containers, firewall] = await Promise.all([
            has('domains') ? api.listDomains() : Promise.resolve([]),
            has('containers') ? api.listContainers() : Promise.resolve([]),
            has('firewall') ? api.getFirewall() : Promise.resolve({ rules: [] }),
        ])
        return { data: { domains, containers, rules: firewall.rules } }
    } catch (e) {
        return { error: e instanceof AgentError ? e.message : "Couldn't reach this server's agent." }
    }
}
