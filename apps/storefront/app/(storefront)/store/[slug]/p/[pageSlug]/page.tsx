import '@/app/(storefront)/store/[slug]/storefront.css'

import { getPublishedPage } from '@/lib/pages'
import { StoreHome } from '../../store-home'
import { createPublicClient } from '@mcloud/db/server'
import type { Metadata } from 'next'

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
    // The same renderer as Home, so product sections on a page get the store's products.
    return <StoreHome slug={slug} pageSlug={pageSlug} />
}
