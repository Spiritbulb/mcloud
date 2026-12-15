import { redirect } from 'next/navigation'
import { getSession } from '@mcloud/auth/server'
import { signPreview } from '@mcloud/verticals/preview'
import { getStoreSettingsData } from '@mcloud/merchant/store-data'
import { createClient } from '@mcloud/db/server'
import EditorClient from './editor-client'
import { webUrl } from '@/lib/host'
import { loginUrlWithReturn } from '@mcloud/auth/routes'
import { defaultHomeSections } from '@/lib/sections'
import { storefrontUrl } from '@mcloud/merchant/storefront-url'
import { isStoreThemeId } from '@/lib/store-themes'
import { effectiveColorSystem } from '@/lib/color-legacy-logic'
import { getStorePlan } from '@mcloud/merchant/plans-server'

/**
 * The Editor: one surface for the home page's sections, their content and the
 * theme, with a live preview of the merchant's real site.
 *
 * Everything the rail edits is schema-declared (THEME_SCHEMA, SECTION_REGISTRY),
 * so this page only loads the VALUES; it knows nothing about which fields exist.
 */
export default async function EditorPage({
    params,
    searchParams,
}: {
    params: Promise<{ orgSlug: string; storeSlug: string }>
    searchParams: Promise<{ theme?: string }>
}) {
    const { orgSlug, storeSlug } = await params
    // The dashboard's Preview button links here with ?theme=<id>. Only a known id is used.
    const { theme: requestedTheme } = await searchParams
    const startTheme = isStoreThemeId(requestedTheme) ? requestedTheme : undefined

    const session = await getSession()
    if (!session?.user) redirect(webUrl(loginUrlWithReturn(`/org/${orgSlug}/${storeSlug}/settings`)))

    const result = await getStoreSettingsData(session.user.id, storeSlug, orgSlug)
    if (result.error || !result.data) redirect(`/org/${orgSlug}/${storeSlug}/settings`)
    const store = result.data

    // The home page's section list is what the sidebar edits. A store with no page
    // row (or an empty one) is rendered from the vertical's defaults, so the Editor
    // starts from those same defaults: what the merchant sees in the list is what
    // the preview shows, and the first save writes the row.
    const supabase = await createClient()
    const plan = await getStorePlan(store.id)
    const { data: page } = await supabase
        .from('pages')
        .select('sections')
        .eq('store_id', store.id)
        .eq('slug', '')
        .maybeSingle()

    // The preview iframe loads the merchant's REAL site with UNSAVED values, so
    // it carries a token proving this session may preview THIS site. Without a
    // secret configured the preview simply does not render: it is never a gate
    // on saving.
    const secret = process.env.PREVIEW_SECRET ?? ''
    const token = secret ? signPreview(store.id, secret) : ''

    const settings =
        store.settings && typeof store.settings === 'object' && !Array.isArray(store.settings)
            ? (store.settings as Record<string, unknown>)
            : {}

    // store.theme is the embedded store_themes row (PostgREST returns a to-one
    // embed as an object, but hands back an array shape in some selects), and is
    // null for a site that has never been themed.
    const rawTheme = (store as { theme?: unknown }).theme
    const themeRow = Array.isArray(rawTheme) ? rawTheme[0] : rawTheme
    const row =
        themeRow && typeof themeRow === 'object' ? (themeRow as Record<string, unknown>) : {}
    // The colour system the Editor edits: what the store saved, or its old colours converted
    // exactly as the storefront renders them. Saving writes it only once it changes.
    const theme = { ...row, colors: effectiveColorSystem(row, typeof settings.colorMode === 'string' ? settings.colorMode : null) }

    const stored = Array.isArray(page?.sections)
        ? (page.sections as unknown as { type: string; settings?: Record<string, unknown> }[])
        : []
    const sections = stored.length ? stored : defaultHomeSections()

    return (
        <EditorClient
            slug={storeSlug}
            storeId={store.id}
            theme={theme}
            sections={sections}
            previewToken={token}
            storefrontOrigin={process.env.NEXT_PUBLIC_STOREFRONT_ORIGIN ?? 'http://localhost:3001'}
            storeSettings={settings}
            liveUrl={storefrontUrl(store.slug, store.custom_domain)}
            startTheme={startTheme}
            plan={plan}
            orgSlug={orgSlug}
        />
    )
}
