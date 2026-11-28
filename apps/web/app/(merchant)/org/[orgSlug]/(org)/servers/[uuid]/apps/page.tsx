// apps/web/app/(merchant)/org/[orgSlug]/(org)/servers/[uuid]/apps/page.tsx
import { notFound } from 'next/navigation'
import { Notice } from '@mcloud/ui/kit/notice'
import { loadServerPanel } from '@/lib/server-panel-page'
import { AgentError, type AgentApp, type AgentContainer } from '@/lib/server-agent/types'
import AppsView from './apps-view'

export default async function ServerAppsPage({ params }: { params: Promise<{ orgSlug: string; uuid: string }> }) {
    const { orgSlug, uuid } = await params
    const { server, api, ctx, panelEnabled } = await loadServerPanel(orgSlug, uuid)
    if (!panelEnabled) notFound()
    if (!server) return null // the layout is already showing why
    if (!api) return <Notice tone="info">Start the server to install and manage apps.</Notice>

    let data: { containers: AgentContainer[]; apps: AgentApp[] } | null = null
    let failure = ''
    try {
        const [containers, apps] = await Promise.all([api.listContainers(), api.listApps()])
        data = { containers, apps }
    } catch (e) {
        failure = e instanceof AgentError ? e.message : "Couldn't reach this server's agent."
    }
    if (!data) return <Notice tone="error">{failure}</Notice>
    return <AppsView orgSlug={orgSlug} uuid={uuid} canManage={ctx.canManage} containers={data.containers} apps={data.apps} />
}
