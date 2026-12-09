import '@/app/(storefront)/store/[slug]/storefront.css'
import { createPublicClient } from '@mcloud/db/server'
import { notFound } from 'next/navigation'
import { resolveTheme } from '@mcloud/themes/resolver'
import type { ProductDetailData, ProductVariant } from '@mcloud/themes/types'
import ProductDetailClient from './product-detail-client'
import { getPublishedPage } from '@/lib/pages'
import { renderPage } from '@/lib/render-page'
import { testimonialsFor } from '@/lib/testimonial-reviews'
import { getStorePlan } from '@mcloud/merchant/plans-server'
import { castStore, castProducts, castCollections } from '@/lib/db-cast'
import { dropRetiredImages } from '@mcloud/merchant/retired-images'
import { storeColors } from '@/lib/store-colors'

// Served from the CDN; merchant edits call revalidateStore(), this is the backstop.
export const revalidate = 3600

export function generateStaticParams() {
    return []
}

interface Props {
    params: Promise<{ slug: string; 'product-slug': string }>
}

export default async function ProductDetailPage({ params }: Props) {
    const { slug, 'product-slug': productSlug } = await params
    const supabase = createPublicClient()

    const { data: rawStore } = await supabase
        .from('stores')
        .select('*, theme:store_themes(puck_pages)')
        .eq('slug', slug)
        .eq('is_active', true)
        .single()
    if (!rawStore) notFound()

    const { data: productData } = await supabase
        .from('products')
        .select('id, name, slug, description, price, compare_at_price, images, inventory_quantity, track_inventory, is_active, sku, metadata')
        .eq('store_id', rawStore.id)
        .eq('slug', productSlug)
        .eq('is_active', true)
        .single()
    if (!productData) {
        // No product with this slug — try a published content page of the same slug.
        const page = await getPublishedPage(rawStore.id, productSlug)
        if (!page) notFound()

        // Build the same render context the home page uses, then render the page.
        const [{ data: rawProducts }, { data: rawCollections }] = await Promise.all([
            supabase
                .from('products')
                .select('id, name, slug, description, price, compare_at_price, images, inventory_quantity, track_inventory')
                .eq('store_id', rawStore.id)
                .eq('is_active', true)
                .order('created_at', { ascending: false }),
            supabase
                .from('collections')
                .select('id, name, slug, description, image_url, position')
                .eq('store_id', rawStore.id)
                .eq('is_active', true)
                .neq('slug', 'featured')
                .order('position', { ascending: true }),
        ])
        const store = castStore(rawStore)
        const pageProducts = castProducts(rawProducts ?? [])
        const collections = castCollections(rawCollections ?? [])
        const html = await renderPage(page.sections, {
            store,
            products: pageProducts,
            collections,
            featuredProducts: pageProducts.slice(0, 8),
            colors: await storeColors(rawStore.id, rawStore.settings),
            plan: await getStorePlan(rawStore.id),
            reviews: await testimonialsFor(supabase, rawStore.id, page.sections),
        })
        return <div data-liquid suppressHydrationWarning dangerouslySetInnerHTML={{ __html: html }} />
    }

    const [{ data: variantsData }, { data: reviewStats }] = await Promise.all([
        supabase
            .from('product_variants')
            .select('id, name, price, inventory_quantity, options, sku, image_url, is_active, position')
            .eq('product_id', productData.id)
            .eq('is_active', true)
            .order('position', { ascending: true }),

        supabase
            .from('product_reviews')
            .select('rating')
            .eq('store_id', rawStore.id)
            .eq('is_published', true),
    ])

    const reviewCount = reviewStats?.length ?? 0
    const avgRating = reviewCount
        ? reviewStats!.reduce((s: number, r: any) => s + r.rating, 0) / reviewCount
        : null

    const product: ProductDetailData = {
        ...productData,
        // Images on the retired R2 storage no longer load (retired-images.ts).
        images: dropRetiredImages((productData.images ?? []) as string[]),
        inventory_quantity: productData.inventory_quantity ?? 0,
        is_active: productData.is_active ?? false,
        metadata: (productData.metadata ?? {}) as ProductDetailData['metadata'],
        variants: (variantsData ?? []) as ProductVariant[],
        reviewCount,
        avgRating,
    }

    const themeId = (rawStore.settings as any)?.themeId ?? 'classic'
    const { ProductDetailPage: ProductDetailPageComponent } = await resolveTheme(themeId)

    return (
        <ProductDetailClient
            storeSlug={slug}
            storeId={rawStore.id}
            product={product}
            variants={(variantsData ?? []) as ProductVariant[]}
            currency={rawStore.currency ?? 'KES'}
            ProductDetailPage={ProductDetailPageComponent}
        />
    )
}
