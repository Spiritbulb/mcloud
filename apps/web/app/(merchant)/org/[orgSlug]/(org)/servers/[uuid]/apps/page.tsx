// apps/web/app/(merchant)/org/[orgSlug]/(org)/servers/[uuid]/apps/page.tsx
import { notFound } from 'next/navigation'
import { Notice } from '@mcloud/ui/kit/notice'
import { loadServerPanel } from '@/lib/server-panel-page'
import { hasFeature } from '@mcloud/agent-protocol/features'
import { panelTabs } from '@/lib/server-agent/panel-gate'
import { AgentError, type AgentApp, type AgentContainer } from '@/lib/server-agent/types'
import AppsView from './apps-view'

export default async function ServerAppsPage({ params }: { params: Promise<{ orgSlug: string; uuid: string }> }) {
    const { orgSlug, uuid } = await params
    const { server, api, ctx, panelEnabled, health, agentError } = await loadServerPanel(orgSlug, uuid)
    if (!panelEnabled) notFound()
    if (api && !panelTabs(health).apps) notFound()
    if (!server) return null // the layout is already showing why
    if (agentError) return <Notice tone="error">{agentError}</Notice>
    if (!api) return <Notice tone="info">Start the server to install and manage apps.</Notice>

    let data: { containers: AgentContainer[]; apps: AgentApp[] | null } | null = null
    let failure = ''
    try {
        const [containers, apps] = await Promise.all([
            hasFeature(health, 'containers') ? api.listContainers() : Promise.resolve([]),
            hasFeature(health, 'apps') ? api.listApps() : Promise.resolve(null),
        ])
        data = { containers, apps }
    } catch (e) {
        failure = e instanceof AgentError ? e.message : "Couldn't reach this server's agent."
    }
    if (!data) return <Notice tone="error">{failure}</Notice>
    return <AppsView orgSlug={orgSlug} uuid={uuid} canManage={ctx.canManage} containers={data.containers} apps={data.apps} />
}
