import '@/app/(storefront)/store/[slug]/storefront.css'
import { createPublicClient } from '@mcloud/db/server'
import { notFound } from 'next/navigation'
import { castStore, castProducts, castCollections, castServices } from '@/lib/db-cast'
import { getReviewAggregates, withReviewAggregates } from '@/lib/reviews'
import { buildHomeContext } from '@/lib/liquid-context'
import { getPage } from '@/lib/pages'
import { pageSections } from '@/lib/page-sections-logic'
import { getStoreLinkBase, getStoreRow } from '@/lib/store-queries'
import { storeColors } from '@/lib/store-colors'
import { withDraftSchemes } from '@/lib/color-logic'
import { renderPage } from '@/lib/render-page'
import { testimonialsFor } from '@/lib/testimonial-reviews'
import { getStorePlan } from '@mcloud/merchant/plans-server'
import { catalogNeeds, defaultHomeSections, type PageSection } from '@/lib/sections'
import { verifyPreview } from '@/lib/preview'
import LiquidHtml from '@/components/store/liquid-html'

export interface HomeProps {
    slug: string
    /** The page to render: '' (Home, the default) or a page's slug, served at /p/<slug>. */
    pageSlug?: string
    preview?: string
    token?: string
    settings?: string
    /** Unsaved page scheme and new scheme ids (color-logic draftSchemesParam), base64url JSON. */
    schemes?: string
}

/**
 * A store page: Home, or any page the merchant made (/p/<slug>). Product sections work on any page:
 * the products, collections and services are loaded for whichever sections the page has.
 * `preview`/`token`/`settings`/`schemes` are the Editor's unsaved-copy handshake and only ever arrive from the dynamic `-preview` route: the public route passes none,
 * so it never reads the request and can be cached.
 */
export async function StoreHome({ slug, pageSlug = '', preview, token, settings, schemes }: HomeProps) {
    const supabase = createPublicClient()

    // Shared with the layout and generateMetadata (one query per request).
    const rawStore = await getStoreRow(slug)
    // Is this the Editor's preview? A VALID token is the only way to be one. It shows a store that
    // is switched off (so the seller can build before opening) and gates the unsaved-draft overrides below.
    const previewing =
        !!rawStore &&
        !!token &&
        !!process.env.PREVIEW_SECRET &&
        verifyPreview(token, rawStore.id, process.env.PREVIEW_SECRET)
    if (!rawStore || (!rawStore.is_active && !previewing)) notFound()

    // The Editor previews UNSAVED copy. Honoured only with that same token:
    // otherwise a crafted URL would let anyone serve a merchant's customers a
    // re-worded version of their own site.
    let draft: PageSection[] | null = null
    if (previewing && preview) {
        try {
            const parsed = JSON.parse(Buffer.from(preview, 'base64url').toString('utf-8'))
            if (Array.isArray(parsed)) draft = parsed
        } catch {
            // A malformed payload renders the saved page.
        }
    }
    // Drafts (unpublished pages) are shown only to the verified preview. Decided before the
    // product reads, and outside the render's try/catch, which would swallow notFound().
    const row = await getPage(rawStore.id, pageSlug, { drafts: previewing })
    const sections = pageSections({ pageSlug, stored: row?.sections ?? null, draft, homeDefaults: defaultHomeSections() })
    if (!sections) notFound()

    // Only the catalogue data this page's sections read (SECTION_CATALOG_NEEDS): an About or FAQ page
    // makes none of these queries.
    const needs = catalogNeeds(sections)
    const none = Promise.resolve({ data: [] as never[] })
    const [
        { data: rawProducts },
        { data: rawCollections },
        { data: featuredRows },
        { data: rawServices },
    ] = await Promise.all([
        !needs.has('products') ? none : supabase
            .from('products')
            .select('id, name, slug, description, price, compare_at_price, images, inventory_quantity, track_inventory')
            .eq('store_id', rawStore.id)
            .eq('is_active', true)
            .order('created_at', { ascending: false }),

        !needs.has('collections') ? none : supabase
            .from('collections')
            .select('id, name, slug, description, image_url, position')
            .eq('store_id', rawStore.id)
            .eq('is_active', true)
            .neq('slug', 'featured')
            .order('position', { ascending: true }),

        !needs.has('featured') ? none : supabase
            .from('collection_products')
            // `!inner` makes the collections.* filters below apply to the join; without the
            // embed in the select they are ignored and "featured" is wrong or empty.
            .select(`
                position,
                collections!inner ( slug, store_id ),
                products (
                    id, name, slug, description, price, compare_at_price,
                    images, inventory_quantity, track_inventory
                )
            `)
            .eq('collections.slug', 'featured')
            .eq('collections.store_id', rawStore.id)
            .order('position', { ascending: true })
            .limit(8),

        !needs.has('services') ? none : (supabase as any)
            .from('services')
            .select('id, name, slug, description, price, is_active, sku, metadata')
            .eq('store_id', rawStore.id)
            .eq('is_active', true)
            .order('created_at', { ascending: false }),
    ])

    const store = castStore(rawStore)
    const baseProducts = castProducts(rawProducts ?? [])
    const collections = castCollections(rawCollections ?? [])
    const services = castServices(rawServices ?? [])

    const baseFeatured = castProducts(
        (featuredRows ?? [])
            .map((row: any) => row.products)
            .filter(Boolean)
    )

    // Real per-product review aggregates — one query for everything on the page.
    const allIds = [...new Set([...baseProducts, ...baseFeatured].map((p) => p.id))]
    const aggregates = allIds.length ? await getReviewAggregates(supabase, rawStore.id, allIds) : new Map()
    const products = withReviewAggregates(baseProducts, aggregates)
    const featured = withReviewAggregates(baseFeatured, aggregates)

    // Render the page via Liquid. A render error shows a short message (see the catch).
    let html: string
    try {
        // The Editor also previews UNSAVED record edits (hero slides, gallery photos), which live in the Editor's draft and are never
        // persisted until Save. Same token gate as `preview` above: honoured only for
        // a verified preview, merged over saved settings
        // so any key the draft doesn't touch still comes from the real store.
        let previewStore = store
        if (previewing && settings) {
            try {
                const override = JSON.parse(Buffer.from(settings, 'base64url').toString('utf-8'))
                if (override && typeof override === 'object' && !Array.isArray(override)) {
                    const savedSettings = (rawStore.settings && typeof rawStore.settings === 'object' && !Array.isArray(rawStore.settings))
                        ? rawStore.settings as Record<string, unknown>
                        : {}
                    const mergedSettings = { ...savedSettings, ...override }
                    previewStore = castStore({ ...rawStore, settings: mergedSettings })
                }
            } catch {
                // A malformed settings payload falls through to the saved settings.
            }
        }

        const context = buildHomeContext({
            store: previewStore,
            products,
            collections,
            featuredProducts: featured.length > 0 ? featured : products.slice(0, 8),
            services,
        })

        // Colours: the saved ones, plus (only for a verified preview) the draft's page scheme and
        // new scheme ids. The draft COLOURS are posted to the preview live, never rendered here.
        let colors = await storeColors(rawStore.id, rawStore.settings)
        if (previewing && schemes) {
            try {
                colors = withDraftSchemes(colors, JSON.parse(Buffer.from(schemes, 'base64url').toString('utf-8')))
            } catch {
                // A malformed payload renders the saved colours.
            }
        }
        // The Editor preview notes sections with nothing to show; a visitor never gets the notes.
        html = await renderPage(sections, {
            ...context, colors, placeholders: previewing, plan: await getStorePlan(rawStore.id),
            linkBase: await getStoreLinkBase(rawStore, previewing),
            reviews: await testimonialsFor(supabase, rawStore.id, sections),
        })
    } catch (err) {
        // No second renderer to fall back to (owner's decision, 2026-12-04): log it and say so plainly.
        console.error('[storefront] Liquid page render failed:', err)
        return (
            <div className="mx-auto max-w-md px-6 py-24 text-center">
                <h1 className="text-xl font-semibold">This page can't be shown right now</h1>
                <p className="mt-2 text-sm opacity-70">Please try again in a few minutes.</p>
            </div>
        )
    }
    return <LiquidHtml html={html} />
}
