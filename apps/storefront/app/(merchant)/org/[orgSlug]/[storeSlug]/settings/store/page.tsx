import type { Metadata } from 'next'
import { getSession } from '@mcloud/auth/server'
import { getStoreSettingsData } from '@mcloud/merchant/store-data'
import { storefrontUrl } from '@mcloud/merchant/storefront-url'
import { storeSectionsFor } from '@mcloud/verticals'
import { reachLinks } from '@/lib/reach-links'
import { settingsSections } from '../settings-nav-logic'
import { storeRows } from './store-page-logic'
import StorePageClient from './store-client'
import { requireSettingsAccess } from '../settings-access'

export const metadata: Metadata = { title: 'Store' }

// Everything that isn't one of the five places, like the Reach app's Store tab. Access is the layout's (see
// settings/layout.tsx); this reads the same store row it loaded (memoised per request) and passes on only the
// rows, the domain and the plan.
export default async function StorePage({ params }: { params: Promise<{ orgSlug: string; storeSlug: string }> }) {
    await requireSettingsAccess(params)
    const { orgSlug, storeSlug } = await params
    const session = await getSession()
    const result = session?.user ? await getStoreSettingsData(session.user.id, storeSlug, orgSlug) : null
    const store = result && !result.error ? result.data : null
    if (!store) return null
    const links = reachLinks(orgSlug, storeSlug)
    const plan = store.plan ?? 'free'
    const sections = settingsSections(storeSectionsFor(), orgSlug, storeSlug, plan, {
        storefront: storefrontUrl(store.slug, store.custom_domain),
        billing: links.billing,
    })
    return <StorePageClient sections={storeRows(sections, { domain: store.custom_domain ?? null, plan })} orgSlug={orgSlug} currentSlug={storeSlug} allStores={links.allStores} />
}
