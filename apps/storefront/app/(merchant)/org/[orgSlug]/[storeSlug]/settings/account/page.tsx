import { getAccountData } from './actions'
import AccountPage from './account-client'
import { redirect } from 'next/navigation'
import { loginUrlWithReturn } from '@mcloud/auth/routes'
import { webUrl } from '@/lib/host'
import { getSession } from '@mcloud/auth/server'
import { getStoreSettingsData } from '@mcloud/merchant/store-data'
import { reachLinks } from '@/lib/reach-links'
import { requireSettingsAccess } from '../settings-access'

export default async function Page({
    params,
}: {
    params: Promise<{ orgSlug: string; storeSlug: string }>
}) {
    await requireSettingsAccess(params)
    const { orgSlug, storeSlug } = await params
    const { user, error } = await getAccountData()
    if (error || !user) redirect(webUrl(loginUrlWithReturn(`/org/${orgSlug}/${storeSlug}/settings/account`)))
    // The store row the layout loaded (memoised per request), for the Upgrade row on free plans.
    const session = await getSession()
    const store = session?.user ? await getStoreSettingsData(session.user.id, storeSlug, orgSlug) : null
    const isPaid = !!(store && !store.error && store.data?.is_pro)
    return <AccountPage user={user} links={reachLinks(orgSlug, storeSlug)} isPaid={isPaid} />
}