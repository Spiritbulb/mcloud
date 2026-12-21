import { getStore } from '@mcloud/db/server'
import { notFound } from 'next/navigation'
import SocialSettingsPage from './social-settings-page'
import { getStorePlan } from '@mcloud/merchant/plans-server';
import { requireSettingsAccess } from '../../settings-access';


export default async function SocialPage({
    params,
}: {
    params: Promise<{ orgSlug: string; storeSlug: string }>
}) {
    await requireSettingsAccess(params)
    const { storeSlug: slug } = await params
    const store = await getStore(slug)
    
    if (!store) notFound()
    const plan = await getStorePlan(store.id)

    return <SocialSettingsPage store={store} plan={plan} />
}