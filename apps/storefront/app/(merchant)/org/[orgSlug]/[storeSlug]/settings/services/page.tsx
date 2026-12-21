import { getStore } from '@mcloud/db/server'
import { notFound } from 'next/navigation'
import ServiceSettings from '@/components/store/service-settings'
import { requireSettingsAccess } from '../settings-access'

export default async function ServicePage({
    params,
}: {
    params: Promise<{ orgSlug: string; storeSlug: string }>
}) {
    await requireSettingsAccess(params)
    const { storeSlug: slug } = await params
    const store = await getStore(slug)
    // A store that is switched off still manages its catalog; only a missing store is a 404.
    if (!store) notFound()

    return (
        <ServiceSettings
            storeId={store.id}
            currency={store.currency}
        />
    )
}
