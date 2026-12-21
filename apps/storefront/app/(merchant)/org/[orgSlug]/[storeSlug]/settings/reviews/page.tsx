import { getStore } from '@mcloud/db/server'
import { notFound } from 'next/navigation'
import ReviewsClient from './reviews-client'
import { requireSettingsAccess } from '../settings-access'

export default async function ReviewsPage({ params }: { params: Promise<{ orgSlug: string; storeSlug: string }> }) {
    await requireSettingsAccess(params)
    const { storeSlug } = await params
    const store = await getStore(storeSlug)
    if (!store) notFound()

    return <ReviewsClient storeId={store.id} storeSlug={store.slug} />
}
