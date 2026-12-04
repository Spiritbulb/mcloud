// themes/resolver.ts
// Maps a themeId to the full set of page components for that theme.

import type { ComponentType } from 'react'
import type {
    ProductsPageProps,
    CartPageProps,
    ProductDetailPageProps,
    BlogListPageProps,
    BlogPostPageProps,
    ServiceDetailsPageProps,
} from './types'

export interface ThemeComponents {
    ProductsPage: ComponentType<ProductsPageProps>
    CartPage: ComponentType<CartPageProps>
    ProductDetailPage: ComponentType<ProductDetailPageProps>
    BlogListPage: ComponentType<BlogListPageProps>
    BlogPostPage: ComponentType<BlogPostPageProps>
    ServiceDetailPage: ComponentType<ServiceDetailsPageProps>
}

const themes: Record<string, () => Promise<ThemeComponents>> = {
    classic: () =>
        Promise.all([
            import('./classic/ProductsPage'),
            import('./classic/CartPage'),
            import('./classic/ProductDetailPage'),
            import('./classic/BlogListPage'),
            import('./classic/BlogPostPage'),
            import('./classic/ServiceDetailsPage'),
        ]).then(([pp, cp, pdp, blp, bpp, sdp]) => ({
            ProductsPage: pp.default,
            CartPage: cp.default,
            ProductDetailPage: pdp.default,
            BlogListPage: blp.default,
            BlogPostPage: bpp.default,
            ServiceDetailPage: sdp.default,
        })),
}
export async function resolveTheme(themeId: string): Promise<ThemeComponents> {
    const loader = themes[themeId] ?? themes.classic
    return loader()
}

export type {
    ProductsPageProps, CartPageProps,
    ProductDetailPageProps, BlogListPageProps, BlogPostPageProps,
    ServiceDetailsPageProps,
}