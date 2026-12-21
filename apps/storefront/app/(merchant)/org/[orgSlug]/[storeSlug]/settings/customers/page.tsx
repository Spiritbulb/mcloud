import { getStore } from '@mcloud/db/server'
import { notFound } from 'next/navigation'
import CustomersPage from './client'
import { getStorePlan } from '@mcloud/merchant/plans-server';
import { requireSettingsAccess } from '../settings-access';

export default async function Page({ params }: { params: Promise<{ orgSlug: string; storeSlug: string }> }) {
    await requireSettingsAccess(params)
    const { storeSlug } = await params

    // The client only ever had the slug, so the store is loaded here for its id
    // and currency. getStore is the same cached, server-side helper the sibling
    // products/services pages use, and it selects the whole row.
    const store = await getStore(storeSlug)
    if (!store) notFound()
    const plan = await getStorePlan(store.id)

    return <CustomersPage slug={storeSlug} plan={plan} currency={store.currency ?? 'KES'} />
}
