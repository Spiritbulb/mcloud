// apps/web/app/(merchant)/org/[orgSlug]/(org)/servers/own/page.tsx
// Add a server you already run. For the org's owners and admins (and platform admins who are members);
// the page authorizes itself, and addOwnServerAction checks the same again before it writes.
import { notFound } from 'next/navigation'
import { getSession } from '@mcloud/auth/server'
import { createClient } from '@mcloud/db/server'
import { PageHeader } from '@mcloud/ui/kit/page-header'
import { isPlatformAdmin } from '@/lib/platform-admin'
import { canAddOwnServer, OWN_SERVER_LIMIT_PER_ORG, ownServerLimitError } from '@/lib/own-server-logic'
import { countOrgOwnServers, getOrgRole } from '@/lib/servers-db'
import AddOwnServer from './add-own-server'
import AgentExplainer from './agent-explainer'

export default async function AddOwnServerPage({ params }: { params: Promise<{ orgSlug: string }> }) {
    const { orgSlug } = await params
    const session = await getSession()
    if (!session?.user) notFound()

    const supabase = await createClient()
    const { data: org } = await supabase.from('orgs').select('id').eq('slug', orgSlug).maybeSingle()
    if (!org) notFound()
    const role = await getOrgRole(org.id, session.user.id)
    const platformAdmin = await isPlatformAdmin(session.user.id)
    if (!canAddOwnServer(role, platformAdmin)) notFound()

    const count = await countOrgOwnServers(org.id)
    const limitReached = ownServerLimitError(count, platformAdmin)

    return (
        <div className="space-y-6">
            <PageHeader
                title="Add your own server"
                description={platformAdmin
                    ? 'Connect a machine you already run. Its agent connects out to mcloud, so nothing needs opening on the server.'
                    : `Connect a machine you already run. Its agent connects out to mcloud, so nothing needs opening on the server. This organization has ${count} of ${OWN_SERVER_LIMIT_PER_ORG} own servers.`}
            />
            <AddOwnServer orgSlug={orgSlug} limitReached={limitReached} />
            <AgentExplainer />
        </div>
    )
}
