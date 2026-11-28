// apps/web/app/(merchant)/org/[orgSlug]/(org)/servers/[uuid]/network/page.tsx
import { notFound } from 'next/navigation'
import { Notice } from '@mcloud/ui/kit/notice'
import { loadServerPanel } from '@/lib/server-panel-page'
import { AgentError, type AgentContainer, type AgentDomain, type FirewallRule } from '@/lib/server-agent/types'
import NetworkView from './network-view'

export default async function ServerNetworkPage({ params }: { params: Promise<{ orgSlug: string; uuid: string }> }) {
    const { orgSlug, uuid } = await params
    const { server, api, ctx, ip, panelEnabled } = await loadServerPanel(orgSlug, uuid)
    if (!panelEnabled) notFound()
    if (!server) return null // the layout is already showing why
    if (!api) return <Notice tone="info">Start the server to manage its domains and firewall.</Notice>

    let data: { domains: AgentDomain[]; containers: AgentContainer[]; rules: FirewallRule[] } | null = null
    let failure = ''
    try {
        const [domains, containers, firewall] = await Promise.all([api.listDomains(), api.listContainers(), api.getFirewall()])
        data = { domains, containers, rules: firewall.rules }
    } catch (e) {
        failure = e instanceof AgentError ? e.message : "Couldn't reach this server's agent."
    }
    if (!data) return <Notice tone="error">{failure}</Notice>
    return <NetworkView orgSlug={orgSlug} uuid={uuid} canManage={ctx.canManage} ip={ip ?? null} domains={data.domains} containers={data.containers} rules={data.rules} />
}
