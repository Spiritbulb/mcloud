// apps/web/app/(merchant)/org/[orgSlug]/servers/[uuid]/logs/page.tsx
// The server's recent log lines, from the system, Docker, SSH, the firewall and the agent. Sample
// data until the agent streams logs (panel-gate.ts).
import { notFound } from 'next/navigation'
import { Notice } from '@mcloud/ui/kit/notice'
import { PageHeader } from '@mcloud/ui/kit/page-header'
import { loadServerPanel } from '@/lib/server-panel-page'
import { sampleLogs } from '@/lib/server-samples'
import SampleNotice from '../sample-notice'
import LogsView from './logs-view'

export default async function ServerLogsPage({ params }: { params: Promise<{ orgSlug: string; uuid: string }> }) {
    const { orgSlug, uuid } = await params
    const { server, sources, now, ctx } = await loadServerPanel(orgSlug, uuid)
    if (!sources.logs) notFound()
    if (!server) return null // the layout is already showing why
    if (!ctx.canManage) return <Notice tone="info">Only an owner or admin can read logs. They can hold passwords and keys.</Notice>

    return (
        <div className="space-y-6">
            <PageHeader title="Logs" description="What the server and your apps have been saying, newest first." />
            {sources.logs === 'sample' && <SampleNotice what="Log streaming" />}
            <LogsView logs={sampleLogs(uuid, now)} />
        </div>
    )
}
