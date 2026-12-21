// apps/web/app/org/[orgSlug]/servers/page.tsx
import { redirect, notFound } from 'next/navigation'
import { getSession } from '@mcloud/auth/server'
import { loginUrlWithReturn } from '@mcloud/auth/routes'
import Link from 'next/link'
import { buttonClass } from '@mcloud/ui/kit/button'
import { EmptyState } from '@mcloud/ui/kit/empty-state'
import { Icon } from '@mcloud/ui/kit/icon'
import { Notice } from '@mcloud/ui/kit/notice'
import { PageHeader } from '@mcloud/ui/kit/page-header'
import { Panel } from '@mcloud/ui/kit/panel'
import { after } from 'next/server'
import { listOrgCloudServers, listOrgOwnServers, syncServerCache } from '@/lib/servers-db'
import { getServerDetail } from '@/lib/upcloud'
import { listRowFromCache, publicIpv4, refreshSplit, type ServerListRow } from '@/lib/server-cache-logic'
import { canAddOwnServer } from '@/lib/own-server-logic'
import { cloudServersEnabled } from '@/lib/cloud-servers'
import { isPlatformAdmin } from '@/lib/platform-admin'
import ServersTable from './servers-table'
import { loadMembership, loadOrg } from '../../load-org'

export default async function ServersPage({
    params,
}: {
    params: Promise<{ orgSlug: string }>
}) {
    const { orgSlug } = await params
    const session = await getSession()
    if (!session?.user) redirect(loginUrlWithReturn(`/org/${orgSlug}/servers`))

    const userId = session.user.id

    // The same memoised lookups the org layout made: no second round trip.
    const org = await loadOrg(orgSlug)
    if (!org) notFound()

    const role = (await loadMembership(org.id, userId))?.role ?? null
    if (!role) notFound()

    const canManage = role === 'owner' || role === 'admin'
    const canAddOwn = canAddOwnServer(role, await isPlatformAdmin(userId))
    // New cloud servers are off unless MCLOUD_CLOUD_SERVERS=on; existing ones still list below.
    const canCreateCloud = canManage && cloudServersEnabled()

    let servers: ServerListRow[] = []
    let error: string | null = null
    try {
        // Every row comes from the database. Cloud rows are a cached copy of UpCloud's details, kept
        // current by the reconcile job; own servers are online while their agent checks in.
        const [cached, ownRows] = await Promise.all([listOrgCloudServers(org.id), listOrgOwnServers(org.id)])
        const own: ServerListRow[] = ownRows.map((r) => ({
            uuid: r.uuid, title: r.title, zone: 'own', plan: 'own', state: r.online ? 'started' : 'stopped', ip: null, own: true,
        }))
        // A row never checked against UpCloud (just created, or older than the cache) is fetched now, so
        // the list is right the first time; a row that is merely old is refreshed after this answer.
        const { now: unsynced, later: stale } = refreshSplit(cached)
        let fresh = new Map<string, ServerListRow>()
        if (unsynced.length > 0) {
            const got = await Promise.allSettled(unsynced.map((u) => getServerDetail(u)))
            const details = got.flatMap((g) => (g.status === 'fulfilled' ? [g.value] : []))
            await syncServerCache(details)
            fresh = new Map(details.map((d) => [d.uuid, listRowFromCache({ ...d, upcloud_uuid: d.uuid, public_ipv4: publicIpv4(d), synced_at: null })]))
        }
        if (stale.length > 0) {
            after(async () => {
                const got = await Promise.allSettled(stale.map((u) => getServerDetail(u)))
                await syncServerCache(got.flatMap((g) => (g.status === 'fulfilled' ? [g.value] : [])))
            })
        }
        const cloud = cached.map((r) => fresh.get(r.upcloud_uuid) ?? listRowFromCache(r))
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
