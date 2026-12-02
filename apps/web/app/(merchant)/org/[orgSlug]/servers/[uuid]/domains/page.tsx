// apps/web/app/(merchant)/org/[orgSlug]/servers/[uuid]/domains/page.tsx
import { notFound } from 'next/navigation'
import { Notice } from '@mcloud/ui/kit/notice'
import { PageHeader } from '@mcloud/ui/kit/page-header'
import { loadServerPanel } from '@/lib/server-panel-page'
import { loadNetworkData } from '../network-data'
import NetworkView from '../network-view'
import SampleNotice from '../sample-notice'

export default async function ServerDomainsPage({ params }: { params: Promise<{ orgSlug: string; uuid: string }> }) {
    const { orgSlug, uuid } = await params
    const panel = await loadServerPanel(orgSlug, uuid)
    const source = panel.sources.domains
    if (!source) notFound()
    if (!panel.server) return null // the layout is already showing why
    const loaded = await loadNetworkData(panel, source)

    return (
        <div className="space-y-6">
            <PageHeader title="Domains" description="Put an app on its own address. HTTPS is set up for you." />
            {source === 'sample' && <SampleNotice what="Domain routing" />}
            {'error' in loaded ? (
                <Notice tone={panel.api ? 'error' : 'info'}>{loaded.error}</Notice>
            ) : (
                <NetworkView
                    show="domains"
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
