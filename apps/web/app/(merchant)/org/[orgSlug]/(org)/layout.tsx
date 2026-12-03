import OrgShell from '../org-shell'
import { getSession } from '@mcloud/auth/server'
import { redirect, notFound } from 'next/navigation'
import { loginUrlWithReturn } from '@mcloud/auth/routes'
import { loadOrg, loadShellUser } from '../load-org'

export default async function OrgPagesLayout({
    children,
    params,
}: {
    children: React.ReactNode
    params: Promise<{ orgSlug: string }>
}) {
    const { orgSlug } = await params
    const session = await getSession()
    if (!session?.user) redirect(loginUrlWithReturn(`/org/${orgSlug}`))

    // Throws on a query error (an outage), so only a missing org is a 404.
    const org = await loadOrg(orgSlug)
    if (!org) notFound()

    const shellUser = await loadShellUser(session.user)

    return (
        <OrgShell org={org} user={shellUser} orgSlug={orgSlug}>
            {children}
        </OrgShell>
    )
}