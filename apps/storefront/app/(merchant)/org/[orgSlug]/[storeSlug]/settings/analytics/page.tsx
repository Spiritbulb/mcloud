import type { Metadata } from 'next'
import { getStore } from '@mcloud/db/server'
import { notFound } from 'next/navigation'
import { getStorePlan } from '@mcloud/merchant/plans-server'
import AnalyticsClient from './analytics-client'
import { requireSettingsAccess } from '../settings-access'

export const metadata: Metadata = {
    title: 'Settings — Analytics',
}

export default async function AnalyticsPage({
    params,
}: {
    params: Promise<{ orgSlug: string; storeSlug: string }>
}) {
    await requireSettingsAccess(params)
    const { orgSlug, storeSlug: slug } = await params
    const store = await getStore(slug)
    if (!store) notFound()

    const plan = await getStorePlan(store.id)

    return (
        <AnalyticsClient
            slug={slug}
            storeName={store.name}
            plan={plan}
            pendingOrdersHref={`/org/${orgSlug}/${slug}/settings/orders?filter=pending`}
        />
    )
}
