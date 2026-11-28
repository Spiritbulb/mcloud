// apps/web/app/(merchant)/org/[orgSlug]/(org)/servers/[uuid]/network/page.tsx
import { notFound } from 'next/navigation'
import { Notice } from '@mcloud/ui/kit/notice'
import { loadServerPanel } from '@/lib/server-panel-page'
import { hasFeature } from '@mcloud/agent-protocol/features'
import { panelTabs } from '@/lib/server-agent/panel-gate'
import { AgentError, type AgentContainer, type AgentDomain, type FirewallRule } from '@/lib/server-agent/types'
import NetworkView from './network-view'

export default async function ServerNetworkPage({ params }: { params: Promise<{ orgSlug: string; uuid: string }> }) {
    const { orgSlug, uuid } = await params
    const { server, api, ctx, ip, panelEnabled, health, agentError } = await loadServerPanel(orgSlug, uuid)
    if (!panelEnabled) notFound()
    if (api && !panelTabs(health).network) notFound()
    if (!server) return null // the layout is already showing why
    if (agentError) return <Notice tone="error">{agentError}</Notice>
    if (!api) return <Notice tone="info">Start the server to manage its domains and firewall.</Notice>

    let data: { domains: AgentDomain[]; containers: AgentContainer[]; rules: FirewallRule[] } | null = null
    let failure = ''
    try {
        const [domains, containers, firewall] = await Promise.all([
            hasFeature(health, 'domains') ? api.listDomains() : Promise.resolve([]),
            hasFeature(health, 'containers') ? api.listContainers() : Promise.resolve([]),
            hasFeature(health, 'firewall') ? api.getFirewall() : Promise.resolve({ rules: [] }),
        ])
        data = { domains, containers, rules: firewall.rules }
    } catch (e) {
        failure = e instanceof AgentError ? e.message : "Couldn't reach this server's agent."
    }
    if (!data) return <Notice tone="error">{failure}</Notice>
    return <NetworkView orgSlug={orgSlug} uuid={uuid} canManage={ctx.canManage} ip={ip ?? null} domains={data.domains} containers={data.containers} rules={data.rules} />
}
