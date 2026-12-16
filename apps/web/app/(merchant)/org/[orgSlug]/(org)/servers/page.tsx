// apps/web/app/org/[orgSlug]/servers/page.tsx
import { redirect, notFound } from 'next/navigation'
import { getSession } from '@mcloud/auth/server'
import { loginUrlWithReturn } from '@mcloud/auth/routes'
import { createClient } from '@mcloud/db/server'
import Link from 'next/link'
import { buttonClass } from '@mcloud/ui/kit/button'
import { EmptyState } from '@mcloud/ui/kit/empty-state'
import { Icon } from '@mcloud/ui/kit/icon'
import { Notice } from '@mcloud/ui/kit/notice'
import { PageHeader } from '@mcloud/ui/kit/page-header'
import { Panel } from '@mcloud/ui/kit/panel'
import { getOrgRole, listOrgOwnServers, listOrgServerUuids, syncServerCache } from '@/lib/servers-db'
import { listServers, getServerDetail } from '@/lib/upcloud'
import { canAddOwnServer, ownServerDetail } from '@/lib/own-server-logic'
import { cloudServersEnabled } from '@/lib/cloud-servers'
import { isPlatformAdmin } from '@/lib/platform-admin'
import ServersTable, { type ServerListRow } from './servers-table'

export default async function ServersPage({
    params,
}: {
    params: Promise<{ orgSlug: string }>
}) {
    const { orgSlug } = await params
    const session = await getSession()
    if (!session?.user) redirect(loginUrlWithReturn(`/org/${orgSlug}/servers`))

    const userId = session.user.id
    const supabase = await createClient()

    const { data: org } = await supabase
        .from('orgs')
        .select('id, name, slug')
        .eq('slug', orgSlug)
        .single()

    if (!org) notFound()

    const role = await getOrgRole(org.id, userId)
    if (!role) notFound()

    const canManage = role === 'owner' || role === 'admin'
    const canAddOwn = canAddOwnServer(role, await isPlatformAdmin(userId))
    // New cloud servers are off unless MCLOUD_CLOUD_SERVERS=on; existing ones still list below.
    const canCreateCloud = canManage && cloudServersEnabled()

    let servers: ServerListRow[] = []
    let error: string | null = null
    try {
        // Own servers come from the database (online while their agent checks in); their uuids are
        // not UpCloud's, so they are never sent to UpCloud or written back by syncServerCache.
        const [allUuids, ownRows] = await Promise.all([listOrgServerUuids(org.id), listOrgOwnServers(org.id)])
        const own: ServerListRow[] = ownRows.map((r) => ({
            ...ownServerDetail({ upcloud_uuid: r.uuid, title: r.title }, null, r.online),
            own: true,
        }))
        const ownUuids = new Set(ownRows.map((r) => r.uuid))
        const uuids = allUuids.filter((u) => !ownUuids.has(u))
        let cloud: Awaited<ReturnType<typeof getServerDetail>>[] = []
        if (uuids.length > 0) {
            const all = await listServers()
            const filtered = all.filter((s) => uuids.includes(s.uuid))
            cloud = await Promise.all(filtered.map((s) => getServerDetail(s.uuid)))
            await syncServerCache(cloud)
        }
        servers = [...cloud, ...own]
    } catch (e) {
        error = e instanceof Error ? e.message : 'Failed to load servers'
    }

    const create = (canCreateCloud || canAddOwn) && (
        <div className="flex flex-wrap items-center gap-2">
            {canAddOwn && (
                <Link href={`/org/${orgSlug}/servers/own`} className={buttonClass(canCreateCloud ? 'secondary' : 'primary')}>
                    {!canCreateCloud && <Icon name="add" size={16} />}
                    Add your own server
                </Link>
            )}
            {canCreateCloud && (
                <Link href={`/org/${orgSlug}/servers/new`} className={buttonClass('primary')}>
                    <Icon name="add" size={16} />
                    Create server
                </Link>
            )}
        </div>
    )

    return (
        <div className="space-y-6">
            <PageHeader
                title="Servers"
                description={canCreateCloud
                    ? 'New servers can take a few minutes to become reachable. Open a server for its details.'
                    : 'Servers this organization runs, with their agent connected to mcloud. Open a server for its details.'}
                actions={create}
            />

            {error && <Notice tone="error">{error}</Notice>}

            {!error && (
                <Panel flush>
                    {servers.length === 0 ? (
                        <EmptyState
                            icon="dns"
                            title="No servers yet"
                            description={canCreateCloud
                                ? 'Create your first server to host apps and services for this organization.'
                                : canAddOwn
                                    ? 'Add a server you already run. mcloud shows its health and lets you manage its containers from here.'
                                    : 'Ask an organization owner or admin to add a server.'}
                            action={canCreateCloud ? (
                                <Link href={`/org/${orgSlug}/servers/new`} className={buttonClass('primary', 'sm')}>
                                    Create your first server
                                </Link>
                            ) : canAddOwn && (
                                <Link href={`/org/${orgSlug}/servers/own`} className={buttonClass('primary', 'sm')}>
                                    Add your own server
                                </Link>
                            )}
                        />
                    ) : (
                        <ServersTable orgSlug={orgSlug} servers={servers} canManage={canManage} />
                    )}
                </Panel>
            )}
        </div>
    )
}
