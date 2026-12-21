import type { Metadata } from 'next'
import { getSession } from '@mcloud/auth/server'
import { getStoreOverview, getStoreSettingsData } from '@mcloud/merchant/store-data'
import SettingsHomeClient from './settings-home-client'
import { requireSettingsAccess } from './settings-access'

export const metadata: Metadata = {
    title: 'Home',
}

export default async function SettingsHomePage({
    params,
}: {
    params: Promise<{ orgSlug: string; storeSlug: string }>
}) {
    await requireSettingsAccess(params)
    const { orgSlug, storeSlug } = await params

    // Fetch Home's data during the server render so it arrives with the page: no post-mount
    // round-trip, no skeleton flash.
    const session = await getSession()
    let initialData = null
    let fullName: string | null = null
    if (session?.user) {
        const [overview, settings] = await Promise.all([
            getStoreOverview(session.user.id, storeSlug, orgSlug),
            // Already loaded by the settings layout (memoised per request): the person's saved name,
            // which the session often lacks.
            getStoreSettingsData(session.user.id, storeSlug, orgSlug),
        ])
        if (!overview.error) initialData = overview.data
        fullName = (!settings.error && settings.data?.user?.name) || session.user.name || null
    }
    // Only the first name leaves the server, for the greeting.
    const firstName = fullName?.trim().split(/\s+/)[0] || null

    return <SettingsHomeClient slug={storeSlug} orgSlug={orgSlug} initialData={initialData} firstName={firstName} />
}
