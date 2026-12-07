import type { Metadata } from 'next'
import { getSession } from '@mcloud/auth/server'
import { getStoreOverview } from '@mcloud/merchant/store-data'
import SettingsHomeClient from './settings-home-client'

export const metadata: Metadata = {
    title: 'Home',
}

export default async function SettingsHomePage({
    params,
}: {
    params: Promise<{ orgSlug: string; storeSlug: string }>
}) {
    const { orgSlug, storeSlug } = await params

    // Fetch Home's data during the server render so it arrives with the page: no post-mount
    // round-trip, no skeleton flash.
    const session = await getSession()
    let initialData = null
    if (session?.user) {
        const overview = await getStoreOverview(session.user.id, storeSlug, orgSlug)
        if (!overview.error) initialData = overview.data
    }
    // Only the first name leaves the server, for the greeting.
    const firstName = session?.user?.name?.trim().split(/\s+/)[0] || null

    return <SettingsHomeClient slug={storeSlug} orgSlug={orgSlug} initialData={initialData} firstName={firstName} />
}
