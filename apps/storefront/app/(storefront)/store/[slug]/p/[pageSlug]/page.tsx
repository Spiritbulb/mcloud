import '@/app/(storefront)/store/[slug]/storefront.css'

import { castStore } from '@/lib/db-cast'
import { buildHomeContext } from '@/lib/liquid-context'
import { getPublishedPage } from '@/lib/pages'
import { renderPage } from '@/lib/render-page'
import { testimonialsFor } from '@/lib/testimonial-reviews'
import { getStorePlan } from '@mcloud/merchant/plans-server'
import { createPublicClient } from '@mcloud/db/server'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { storeColors } from '@/lib/store-colors'

// A store's own pages (About, Contact, anything the merchant authors) live as
// rows in `pages` with a section list, exactly like the home page. Home is
// `slug = ''`; everything else renders here.
//
// The route is /p/{pageSlug} rather than /{pageSlug} because the storefront
// already has a catch-all product route at /[product-slug]. Without the prefix,
// /about would be swallowed by it and 404 as a missing product.

// Served from the CDN; merchant edits call revalidateStore(), this is the backstop.
export const revalidate = 3600

export function generateStaticParams() {
    return []
}

type Params = Promise<{ slug: string; pageSlug: string }>

async function loadStore(slug: string) {
    const supabase = createPublicClient()
    const { data } = await supabase
        .from('stores')
        .select('*')
        .eq('slug', slug)
        .single()
    return data
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const { slug, pageSlug } = await params
    const rawStore = await loadStore(slug)
    if (!rawStore) return { title: 'Not found' }

    const page = await getPublishedPage(rawStore.id, pageSlug)
    if (!page) return { title: rawStore.name }

    return {
        title: `${page.title} · ${rawStore.name}`,
        description: rawStore.description ?? undefined,
    }
}

export default async function StorePage({ params }: { params: Params }) {
    const { slug, pageSlug } = await params

    const rawStore = await loadStore(slug)
    // A store that is switched off shows coming soon (store-gate-logic.ts), never its pages.
    if (!rawStore || !rawStore.is_active) notFound()

    // Unpublished or nonexistent pages are indistinguishable from the outside:
    // both are simply not there.
    const page = await getPublishedPage(rawStore.id, pageSlug)
    if (!page || page.sections.length === 0) notFound()

    const store = castStore(rawStore)
    const context = buildHomeContext({
        store,
        products: [],
        collections: [],
        featuredProducts: [],
    })

    const html = await renderPage(page.sections, {
        ...context,
        colors: await storeColors(rawStore.id, rawStore.settings),
        plan: await getStorePlan(rawStore.id),
        reviews: await testimonialsFor(createPublicClient(), rawStore.id, page.sections),
    })

    return <div data-liquid suppressHydrationWarning dangerouslySetInnerHTML={{ __html: html }} />
}
