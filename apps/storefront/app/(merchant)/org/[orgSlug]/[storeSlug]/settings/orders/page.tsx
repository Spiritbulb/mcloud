import { getStore } from '@mcloud/db/server'
import { notFound } from 'next/navigation'
import OrderSettings from '@/components/store/order-settings'
import { parseOrderFilter } from '@/components/store/order-logic'

export default async function OrdersPage({
    params,
    searchParams,
}: {
    params: Promise<{ orgSlug: string; storeSlug: string }>
    searchParams: Promise<{ filter?: string | string[] }>
}) {
    const { storeSlug: slug } = await params
    const store = await getStore(slug)
    if (!store) notFound()

    return <OrderSettings storeId={store.id} currency={store.currency} initialFilter={parseOrderFilter((await searchParams).filter)} />
}