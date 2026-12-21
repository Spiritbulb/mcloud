import type { Metadata } from 'next'
import { getStore } from '@mcloud/db/server'
import { notFound } from 'next/navigation'
import { getReachStatus } from '@/lib/admin/reach-actions'
import ReachClient from './reach-client'
import { requireSettingsAccess } from '../settings-access'

export const metadata: Metadata = {
    title: 'Reach marketplace',
}

export default async function ReachSettingsPage({
    params,
}: {
    params: Promise<{ orgSlug: string; storeSlug: string }>
}) {
    await requireSettingsAccess(params)
    const { storeSlug } = await params
    const store = await getStore(storeSlug)
    if (!store) notFound()

    const status = await getReachStatus(store.id)
    return <ReachClient storeId={store.id} storeName={store.name} initial={status.ok ? status : null} initialError={status.ok ? null : status.error} />
}
