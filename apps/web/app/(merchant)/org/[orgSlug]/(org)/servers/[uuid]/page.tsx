// apps/web/app/(merchant)/org/[orgSlug]/(org)/servers/[uuid]/page.tsx
// One server: general information and, for owners and admins, start/stop/restart, rename and delete.
import { redirect, notFound } from 'next/navigation'
import Link from 'next/link'
import { getSession } from '@mcloud/auth/server'
import { loginUrlWithReturn } from '@mcloud/auth/routes'
import { createClient } from '@mcloud/db/server'
import { Icon } from '@mcloud/ui/kit/icon'
import { Notice } from '@mcloud/ui/kit/notice'
import { PageHeader } from '@mcloud/ui/kit/page-header'
import { getOrgRole, listOrgServerUuids, syncServerCache } from '@/lib/servers-db'
import { getServerDetail, isReverbUpcloud } from '@/lib/upcloud'
import { costLine } from './server-detail-logic'
import ServerDetail from './server-detail'

export default async function ServerPage({
    params,
}: {
    params: Promise<{ orgSlug: string; uuid: string }>
}) {
    const { orgSlug, uuid } = await params
    const session = await getSession()
    if (!session?.user) redirect(loginUrlWithReturn(`/org/${orgSlug}/servers/${uuid}`))

    const supabase = await createClient()
    const { data: org } = await supabase.from('orgs').select('id').eq('slug', orgSlug).single()
    if (!org) notFound()

    const role = await getOrgRole(org.id, session.user.id)
    if (!role) notFound()
    if (!(await listOrgServerUuids(org.id)).includes(uuid)) notFound()

    const canManage = role === 'owner' || role === 'admin'

    const { data: row } = await supabase
        .from('servers')
        .select('id, created_at, created_by')
        .eq('upcloud_uuid', uuid)
        .single()
    const [{ data: creator }, { data: billing }] = await Promise.all([
        row?.created_by
            ? supabase.from('users').select('name, email').eq('id', row.created_by).maybeSingle()
            : Promise.resolve({ data: null }),
        row ? supabase.from('server_billing').select('hourly_rate_cents').eq('server_id', row.id).maybeSingle() : Promise.resolve({ data: null }),
    ])

    const reverb = isReverbUpcloud()
    const sshJump = reverb ? process.env.REVERB_UPCLOUD_SSH_JUMP?.trim() || 'bentley@reverb' : undefined

    let server: Awaited<ReturnType<typeof getServerDetail>> | null = null
    let error: string | null = null
    try {
        server = await getServerDetail(uuid)
        await syncServerCache([server])
    } catch (e) {
        error = e instanceof Error ? e.message : 'The server could not be loaded.'
    }

    const back = (
        <Link href={`/org/${orgSlug}/servers`} className="inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
            <Icon name="arrow_back" size={14} />
            Servers
        </Link>
    )

    if (!server) {
        return (
            <div className="space-y-6">
                {back}
                <PageHeader title="Server" />
                <Notice tone="error">{error}</Notice>
            </div>
        )
    }

    return (
        <div className="space-y-6">
            {back}
            <ServerDetail
                orgSlug={orgSlug}
                initial={server}
                canManage={canManage}
                sshJump={sshJump}
                createdAt={row?.created_at ?? null}
                createdBy={creator?.name || creator?.email || null}
                cost={costLine(billing?.hourly_rate_cents ?? null, reverb)}
            />
        </div>
    )
}
