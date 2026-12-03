// apps/web/app/(merchant)/org/[orgSlug]/(org)/servers/own/page.tsx
// Add a server you already run. Platform admins only for now; the page authorizes itself.
import { notFound } from 'next/navigation'
import { getSession } from '@mcloud/auth/server'
import { createClient } from '@mcloud/db/server'
import { PageHeader } from '@mcloud/ui/kit/page-header'
import { isPlatformAdmin } from '@/lib/platform-admin'
import { getOrgRole } from '@/lib/servers-db'
import AddOwnServer from './add-own-server'

export default async function AddOwnServerPage({ params }: { params: Promise<{ orgSlug: string }> }) {
    const { orgSlug } = await params
    const session = await getSession()
    if (!session?.user) notFound()
    if (!(await isPlatformAdmin(session.user.id))) notFound()

    const supabase = await createClient()
    const { data: org } = await supabase.from('orgs').select('id').eq('slug', orgSlug).maybeSingle()
    if (!org || !(await getOrgRole(org.id, session.user.id))) notFound()

    return (
        <div className="space-y-6">
            <PageHeader
                title="Add your own server"
                description="Connect a machine you already run. Its agent connects out to mcloud, so nothing needs opening on the server."
            />
            <AddOwnServer orgSlug={orgSlug} />
        </div>
    )
}
