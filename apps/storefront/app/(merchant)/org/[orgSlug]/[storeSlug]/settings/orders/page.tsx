import { getStore } from '@mcloud/db/server'
import { notFound } from 'next/navigation'
import OrderSettings from '@/components/store/order-settings'
import { initialView } from '@/components/store/order-logic'
import { storefrontUrl } from '@mcloud/merchant/storefront-url'
import { requireSettingsAccess } from '../settings-access'

export default async function OrdersPage({
    params,
    searchParams,
}: {
    params: Promise<{ orgSlug: string; storeSlug: string }>
    searchParams: Promise<{ filter?: string | string[]; order?: string | string[] }>
}) {
    await requireSettingsAccess(params)
    const { storeSlug: slug } = await params
    const store = await getStore(slug)
    if (!store) notFound()

    return (
        <OrderSettings
            storeId={store.id}
            store={{ name: store.name, ordersUrl: `${storefrontUrl(store.slug, store.custom_domain)}/orders` }}
            initial={initialView(await searchParams)}
        />
    )
}
