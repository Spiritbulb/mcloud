// Every settings page calls this first. The layout also checks access, but Next does not re-run a
// layout on client navigation between its pages, so a page must never rely on it: most pages read
// the store with the service-role client. getStoreSettingsData is memoised per request, so on a
// full load this is the layout's own lookup, not a second one.
import { notFound, redirect } from 'next/navigation'
import { getSession } from '@mcloud/auth/server'
import { getStoreSettingsData } from '@mcloud/merchant/store-data'

type SettingsParams = Promise<{ orgSlug: string; storeSlug: string }>

/** The store as the settings layout sees it (row, theme, plan, role, org), or a 404. */
export async function requireSettingsAccess(params: SettingsParams) {
    const { orgSlug, storeSlug } = await params
    const session = await getSession()
    if (!session?.user) notFound()
    const result = await getStoreSettingsData(session.user.id, storeSlug, orgSlug)
    if (result.error === 'wrong_org') redirect(`/org/${result.correctOrgSlug}/${storeSlug}/settings`)
    if (result.error !== null) notFound()
    return result.data
}
