import { redirect, notFound } from 'next/navigation'
import { getSession } from '@mcloud/auth/server'
import { loginUrlWithReturn } from '@mcloud/auth/routes'
import { createClient } from '@mcloud/db/server'
import OrgSettingsClient from './org-settings-client'
import WhatsAppPanel from './whatsapp-panel'
import { getWhatsAppConfig } from '@/lib/whatsapp/config'
import { getLinkForUser, maskWaId } from '@/lib/whatsapp/whatsapp-store'

export default async function OrgSettingsPage({
    params,
}: {
    params: Promise<{ orgSlug: string }>
}) {
    const { orgSlug } = await params
    const session = await getSession()
    if (!session?.user) redirect(loginUrlWithReturn(`/org/${orgSlug}/settings`))

    const userId = session.user.id
    const supabase = await createClient()

    const { data: org } = await supabase
        .from('orgs')
        .select('id, name, slug, logo_url, icon_url, owner_id')
        .eq('slug', orgSlug)
        .single()

    if (!org) notFound()

    const { data: membership } = await supabase
        .from('org_members')
        .select('role')
        .eq('org_id', org.id)
        .eq('user_id', userId)
        .maybeSingle()

    // Any member may open Settings: the WhatsApp link below is personal. The org's own settings
    // are for owners and admins only, and nothing about them is loaded or passed for anyone else.
    if (!membership) notFound()
    const canEditOrg = membership.role === 'admin' || membership.role === 'owner'

    const storeCount = canEditOrg
        ? (await supabase.from('stores').select('id', { count: 'exact', head: true }).eq('org_id', org.id)).count
        : 0

    // A failure here (for example the migration is not applied yet) must not break org settings.
    const link = await getLinkForUser(userId).catch(() => null)

    return (
        <div className="space-y-6">
            {canEditOrg && (
                <OrgSettingsClient
                    org={org}
                    isOwner={org.owner_id === userId}
                    storeCount={storeCount ?? 0}
                />
            )}
            <WhatsAppPanel configured={getWhatsAppConfig() !== null} linkedAs={link ? maskWaId(link.waId) : null} />
        </div>
    )
}
