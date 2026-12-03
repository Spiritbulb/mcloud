// apps/web/app/(merchant)/org/[orgSlug]/servers/[uuid]/apps/page.tsx
import { notFound } from 'next/navigation'
import { Notice } from '@mcloud/ui/kit/notice'
import { PageHeader } from '@mcloud/ui/kit/page-header'
import { loadServerPanel } from '@/lib/server-panel-page'
import { hasFeature } from '@mcloud/agent-protocol/features'
import { AgentError, type AgentApp, type AgentContainer } from '@/lib/server-agent/types'
import AppsView from './apps-view'

export default async function ServerAppsPage({ params }: { params: Promise<{ orgSlug: string; uuid: string }> }) {
    const { orgSlug, uuid } = await params
    const { server, api, ctx, sources, health, agentError } = await loadServerPanel(orgSlug, uuid)
    if (!sources.apps) notFound()
    if (!server) return null // the layout is already showing why
    const header = <PageHeader title="Apps" description="Databases, web servers and any Docker image, running on this server." />
    if (agentError) return <div className="space-y-6">{header}<Notice tone="error">{agentError}</Notice></div>
    if (!api) return <div className="space-y-6">{header}<Notice tone="info">Start the server to install and manage apps.</Notice></div>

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
    if (!data) return <div className="space-y-6">{header}<Notice tone="error">{failure}</Notice></div>
    return (
        <div className="space-y-6">
            {header}
            <AppsView orgSlug={orgSlug} uuid={uuid} canManage={ctx.canManage} containers={data.containers} apps={data.apps} />
        </div>
    )
}
