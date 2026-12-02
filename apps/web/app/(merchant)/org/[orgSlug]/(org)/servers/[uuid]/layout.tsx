// apps/web/app/(merchant)/org/[orgSlug]/(org)/servers/[uuid]/layout.tsx
// The frame around one server: title, state, power controls and tabs. The pages inside load and
// authorize for themselves (loadServerPanel); this does not guard them.
import Link from 'next/link'
import { Status } from '@mcloud/ui/kit/badge'
import { Icon } from '@mcloud/ui/kit/icon'
import { Notice } from '@mcloud/ui/kit/notice'
import { PageHeader } from '@mcloud/ui/kit/page-header'
import { loadServerPanel } from '@/lib/server-panel-page'
import { agentMode } from '@/lib/server-agent'
import { panelTabs } from '@/lib/server-agent/panel-gate'
import { ZONE_META } from '@/lib/new-server-logic'
import { STATE_TONE, stateLabel } from '../server-state'
import PowerActions from './power-actions'
import ServerTabs from './server-tabs'

export default async function ServerLayout({
    children,
    params,
}: {
    children: React.ReactNode
    params: Promise<{ orgSlug: string; uuid: string }>
}) {
    const { orgSlug, uuid } = await params
    const { server, loadError, ctx, health, basePath } = await loadServerPanel(orgSlug, uuid)
    const tabs = panelTabs(health)

    const zone = server ? ZONE_META[server.zone] : undefined

    return (
        <div className="space-y-6">
            <Link href={`/org/${orgSlug}/servers`} className="inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
                <Icon name="arrow_back" size={14} />
                Servers
            </Link>

            <PageHeader
                title={server?.title ?? 'Server'}
                description={
                    server && (
                        <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
                            <Status tone={STATE_TONE[server.state] ?? 'neutral'}>{stateLabel(server.state)}</Status>
                            <span>{zone ? `${zone.city}, ${zone.country}` : server.zone}</span>
                            <span>{server.core_number} vCPU, {Math.round(Number(server.memory_amount) / 1024)} GB RAM</span>
                        </span>
                    )
                }
                actions={server && ctx.canManage ? <PowerActions orgSlug={orgSlug} uuid={uuid} state={server.state} title={server.title} /> : undefined}
            />

            {loadError && <Notice tone="error">{loadError}</Notice>}
            {agentMode() === 'mock' && (
                <Notice tone="warning">
                    The apps, domains and network tabs are showing sample data. Nothing you do here changes a real server.
                </Notice>
            )}

            {server && (tabs.apps || tabs.network) && <ServerTabs basePath={basePath} tabs={tabs} />}

            {children}
        </div>
    )
}
