// apps/web/app/(merchant)/org/[orgSlug]/servers/[uuid]/firewall/page.tsx
import { notFound } from 'next/navigation'
import { Notice } from '@mcloud/ui/kit/notice'
import { PageHeader } from '@mcloud/ui/kit/page-header'
import { loadServerPanel } from '@/lib/server-panel-page'
import { loadNetworkData } from '../network-data'
import NetworkView from '../network-view'
import SampleNotice from '../sample-notice'

export default async function ServerFirewallPage({ params }: { params: Promise<{ orgSlug: string; uuid: string }> }) {
    const { orgSlug, uuid } = await params
    const panel = await loadServerPanel(orgSlug, uuid)
    const source = panel.sources.firewall
    if (!source) notFound()
    if (!panel.server) return null // the layout is already showing why
    const loaded = await loadNetworkData(panel, source)

    return (
        <div className="space-y-6">
            <PageHeader title="Firewall" description="Only the ports listed here are open to the internet. Everything else is blocked." />
            {source === 'sample' && <SampleNotice what="The firewall" />}
            {'error' in loaded ? (
                <Notice tone={panel.api ? 'error' : 'info'}>{loaded.error}</Notice>
            ) : (
                <NetworkView
                    show="firewall"
                    sample={source === 'sample'}
                    orgSlug={orgSlug}
                    uuid={uuid}
                    canManage={panel.ctx.canManage}
                    ip={panel.ip ?? null}
                    {...loaded.data}
                />
            )}
        </div>
    )
}
