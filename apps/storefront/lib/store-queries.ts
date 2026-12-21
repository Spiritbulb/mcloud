// Per-request deduplicated reads for a public store render. layout.tsx, generateMetadata
// and page.tsx all need the same rows; React cache() makes them one query each per render
// instead of one per caller.
//
// These use the cookie-free client on purpose: reading cookies() or headers() anywhere in
// a page's render tree makes the whole page dynamic, and a public store page that is
// dynamic runs a function on every view instead of being served from the CDN.
import { cache } from 'react'
import { unstable_cache } from 'next/cache'
import { createPublicClient } from '@mcloud/db/server'
import { getStoreSubscriptionRows } from '@mcloud/merchant/plans-server'
import { resolvePlan } from '@mcloud/merchant/plans'
import { customDomainServed } from '@mcloud/merchant/domain-grace'
import { storeLinkBase } from './host'
import { dropRetiredImages } from '@mcloud/merchant/retired-images'

/** The store columns a public page may read. Not owner_id, org_id, views or the legacy is_pro/pro_* cache. */
export const PUBLIC_STORE_COLUMNS =
    'id, name, slug, description, logo_url, icon_url, currency, settings, is_active, custom_domain, timezone, type, created_at, updated_at'

/** The cache tag every cached page of a store carries. One tag purges all of them. */
export const storeTag = (slug: string) => `store:${slug}`

/**
 * The store row by slug (any is_active state), or null.
 *
 * Wrapped in the data cache with the store's tag on purpose: every public page of a store
 * renders under the same layout, which calls this, so each page's cached HTML inherits the
 * tag. revalidateStore() then clears the whole store in one call. (revalidatePath cannot:
 * it matches one URL, not a store's pages, and the layout's data is baked into all of them.)
 */
const loadStoreRow = (slug: string) =>
    unstable_cache(
        async () => {
            const { data } = await createPublicClient()
                .from('stores')
                // Only what public pages render: this row is handed to client components, so owner,
                // org and plan columns would reach every visitor's browser. Plans come from getStorePlan.
                .select(PUBLIC_STORE_COLUMNS)
                .eq('slug', slug)
                .single()
            // Logo, icon and settings images on the retired R2 storage no longer load.
            return data ? dropRetiredImages(data) : data
        },
        ['store-row', slug],
        // Must not be shorter than the pages' own `revalidate` (3600): Next gives a page the
        // shortest lifetime of any cached data it reads, so a smaller value here silently
        // shortens the cache of every page of the store. Edits purge by tag, not by time.
        { tags: [storeTag(slug)], revalidate: 3600 },
    )()

export const getStoreRow = cache(loadStoreRow)

/** The store row for a public page: the cached, tagged row above, or null when there is none or it is switched off. */
export async function getActiveStoreRow(slug: string) {
    const row = await getStoreRow(slug)
    return row && row.is_active ? row : null
}

const STORE_THEME_COLUMNS =
    'id, store_id, theme_id, colors, primary_color, secondary_color, accent_color, background_color, foreground_color, muted_color, dark_primary_color, dark_secondary_color, dark_accent_color, dark_background_color, dark_foreground_color, dark_muted_color, heading_font, body_font, font_scale, border_radius, created_at, updated_at'

export const getStoreTheme = cache(async (storeId: string) => {
    const { data } = await createPublicClient()
        .from('store_themes')
        // Every column but the legacy puck_content/puck_pages JSON, which nothing reads and can be large.
        .select(STORE_THEME_COLUMNS)
        .eq('store_id', storeId)
        .single()
    return data
})

/** The store's effective plan (best active, unexpired subscription), once per render. */
export const getStorePlanCached = cache(async (storeId: string) => resolvePlan(await getStoreSubscriptionRows(storeId)))

/**
 * The prefix in-store links start with on this store's pages (storeLinkBase): '' when it is served on its
 * own domain, '/store/<slug>' otherwise. Reads the subscription rows only for a store with a custom domain.
 */
const linkBaseFor = cache(async (storeId: string, slug: string, customDomain: string | null, preview: boolean) => {
    const domainServed = customDomain ? customDomainServed(await getStoreSubscriptionRows(storeId)) : false
    return storeLinkBase({ slug, customDomain, domainServed, preview })
})
export function getStoreLinkBase(store: { id: string; slug: string; custom_domain: string | null }, preview = false): Promise<string> {
    return linkBaseFor(store.id, store.slug, store.custom_domain, preview)
}
