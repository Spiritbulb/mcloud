// app/(storefront)/store/[slug]/layout.tsx
// The scheme rules live here: every store page wears them, the account pages included
// (they imported nothing and rendered in the admin's colours).
import './storefront.css'
import { CartProvider } from '@/contexts/CartContext'
import LiquidCartBridge from '@/components/store/liquid-cart-bridge'
import { CustomerAuthProvider } from '@/contexts/CustomerAuthContext'
import { StoreProvider } from '@/contexts/StoreContext'
import { WishlistProvider } from '@/contexts/WishlistContext'
import { planHasFeature } from '@mcloud/merchant/plans'
import { getStoreLinkBase, getStorePlanCached, getStoreRow, getStoreTheme } from '@/lib/store-queries'
import { fontScalePercent, googleFontsHref } from '@/lib/fonts'
import { schemeCss } from '@/lib/color-logic'
import { effectiveColorSystem } from '@/lib/color-legacy-logic'
import { getNavPages } from '@/lib/pages'
import LayoutWrapper from '@/components/store/layout-wrapper'
import PreviewListener from '@/components/store/preview-listener'
import EditorBridge from '@/components/store/editor-bridge'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { storeInfoFrom } from '@/lib/store-info-logic'


// No store is prebuilt: each is generated on first visit and then served from the cache.
// Declaring this is what makes Next treat the dynamic route as cacheable (ISR).
export function generateStaticParams() {
    return []
}

async function getStore(slug: string) {
    const store = await getStoreRow(slug)
    if (!store) return notFound()

    // Pro is the only plan that hides Menengai Cloud branding (PLAN_LIMITS.pro.features.removeBranding).
    const plan = await getStorePlanCached(store.id)
    return { ...store, hideBranding: planHasFeature(plan, 'removeBranding') }
}


export async function generateMetadata({
    params,
}: {
    params: Promise<{ slug: string }>
}): Promise<Metadata> {
    const { slug } = await params
    const store = await getStore(slug)

    // The square icon when set; otherwise the logo, which browsers fit (and shrink) into a square.
    // A store with neither shows the Menengai Cloud icon, unless its plan hides our branding.
    // `||`, not `??`: a retired R2 image is blanked to '' (store-queries.ts), and should fall through too.
    const icon = store?.icon_url || store?.logo_url || (store?.hideBranding ? null : '/icons/icon-192.png')

    return {
        title: store?.name ?? 'Store',
        icons: icon ? { icon, apple: icon } : undefined,
    }
}




export default async function StoreLayout({
    children,
    params,
}: {
    children: React.ReactNode
    params: Promise<{ slug: string }>
}) {
    const { slug } = await params

    const store = await getStore(slug)
    // Theme and nav pages only need the store id, so they run together.
    const [theme, navPages, linkBase] = await Promise.all([
        getStoreTheme(store.id),
        // The store's own published pages, linked from the nav. Without this an
        // authored page (About, Contact) is reachable only by typing its URL.
        getNavPages(store.id),
        // Bare links on the store's own domain, decided from the store (a cached page cannot read the host).
        getStoreLinkBase(store),
    ])

    // Colours are the store's colour schemes (lib/color-logic.ts): one stylesheet rule per
    // scheme, worn by the page, header, footer and each section through data-sf-scheme.
    // A store that has not saved schemes yet renders its old colours, converted.
    const colors = effectiveColorSystem(theme, (store?.settings as { colorMode?: string } | null)?.colorMode)
    const cssVars = theme
        ? ({
            '--sf-font-heading': `'${theme.heading_font}', serif`,
            '--sf-font-body': `'${theme.body_font}', sans-serif`,
            '--sf-font-scale': theme.font_scale,
            '--sf-border-radius': theme.border_radius,
        } as React.CSSProperties)
        : {}

    // A theme names its fonts, but naming one does not make it render: without a
    // webfont the browser silently falls back (a store asking for Quicksand got
    // serif). Pull whatever the theme names from Google Fonts so the choice is
    // real. System stacks are skipped since they need no fetch.
    const fontHref = googleFontsHref([theme?.heading_font, theme?.body_font])

    // Text size. Templates size text in rem, which follows <html>, so the scale is
    // applied there; a variable on the wrapper could not reach it. Re-checked here
    // because the value is written into a stylesheet.
    const textScale = fontScalePercent(theme?.font_scale)

    return (
        // CustomerAuthProvider asks /api/store/[slug]/auth/me from the browser, so the page stays cacheable
        <CustomerAuthProvider storeSlug={slug}>
            {fontHref && (
                <link rel="stylesheet" href={fontHref} />
            )}
            {textScale !== null && <style>{`html{font-size:${textScale}%}`}</style>}
            {/* Only parsed hex colours and slug ids reach this (schemeCss re-checks both). */}
            <style id="sf-schemes">{schemeCss(colors)}</style>
            {/* Applies unsaved theme values from the Editor. Inert unless framed by
                this app (CSP frame-ancestors 'self'): a visitor is never framed. */}
            <PreviewListener />
            {/* Click a section here -> the Editor opens it; select one there -> this
                outlines it. Same containment as PreviewListener. */}
            <EditorBridge />
            <StoreProvider slug={slug} basePath={linkBase} name={store?.name ?? ''} info={storeInfoFrom(store, theme?.theme_id)}>
                {/* WishlistProvider resolves the store + customer server-side via the slug. */}
                <WishlistProvider storeSlug={slug}>
                    <CartProvider storeSlug={slug}>
                        <LiquidCartBridge />
                        <LayoutWrapper store={store} settings={store?.settings} cssVars={cssVars} colors={colors} pages={navPages}>
                            {children}
                        </LayoutWrapper>
                    </CartProvider>
                </WishlistProvider>
            </StoreProvider>
        </CustomerAuthProvider>
    )
}