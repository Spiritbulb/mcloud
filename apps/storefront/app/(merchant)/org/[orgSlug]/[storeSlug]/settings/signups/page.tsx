import { getStore } from '@mcloud/db/server'
import { notFound } from 'next/navigation'
import SignupsClient from './signups-client'
import { requireSettingsAccess } from '../settings-access'

export default async function SignupsPage({ params }: { params: Promise<{ orgSlug: string; storeSlug: string }> }) {
    await requireSettingsAccess(params)
    const { storeSlug } = await params
    const store = await getStore(storeSlug)
    if (!store) notFound()
    return <SignupsClient storeId={store.id} storeSlug={store.slug} />
}
