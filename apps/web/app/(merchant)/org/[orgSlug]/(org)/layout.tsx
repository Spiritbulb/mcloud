import OrgShell from '../org-shell'
import { getSession } from '@mcloud/auth/server'
import { redirect, notFound } from 'next/navigation'
import { loginUrlWithReturn } from '@mcloud/auth/routes'
import { loadMembership, loadOrg, loadShellUser } from '../load-org'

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
    // Non-members get the same 404 as a missing org: nothing about the org (not even its name or logo
    // in the shell) is shown to them. Cached, so the pages' own membership checks cost nothing more.
    if (!(await loadMembership(org.id, session.user.id))) notFound()

    const shellUser = await loadShellUser(session.user)

    return (
        <OrgShell org={org} user={shellUser} orgSlug={orgSlug}>
            {children}
        </OrgShell>
    )
}