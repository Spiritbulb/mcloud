'use client'

import { createContext, useContext, useCallback, useMemo, useSyncExternalStore, type ReactNode } from 'react'
import { storeBasePath } from '@/lib/host'
import { DEFAULT_STORE_INFO, type StoreInfo } from '@/lib/store-info-logic'

interface StoreContextValue {
    /** The store's internal slug (e.g. "spiritb"). */
    slug: string
    /**
     * URL prefix for in-store links. Empty string on a custom domain
     * (white-labelled, so links are bare: "/cart"), or "/store/{slug}" on the
     * platform host. Never ends with a trailing slash.
     */
    basePath: string
    /** True when the storefront is served from the merchant's own domain. */
    isCustomDomain: boolean
    /** The store's display name ('' when the layout did not pass one). */
    name: string
    /** Theme, currency, contact and guest checkout, from the layout (no request of their own). */
    info: StoreInfo
}

const StoreContext = createContext<StoreContextValue | null>(null)

const subscribeToNothing = () => () => {}
const readHost = () => window.location.host
// The server render (and the cached HTML) uses the link prefix the layout worked out from the store
// (getStoreLinkBase: bare on the store's own domain). In the browser the real host decides, which only
// differs where the page is shown off its usual host (the Editor preview, a local build). The host is not
// read on the server on purpose: reading headers() there would make every store page dynamic.
const noHost = () => ''

export function StoreProvider({ children, slug, basePath: serverBasePath, name = '', info = DEFAULT_STORE_INFO }: {
    children: ReactNode
    slug: string
    /** The server's link prefix (getStoreLinkBase). Missing: the platform form, /store/<slug>. */
    basePath?: string
    name?: string
    info?: StoreInfo
}) {
    const host = useSyncExternalStore(subscribeToNothing, readHost, noHost)
    const value = useMemo(() => {
        // '' is the server snapshot: no host yet, so use the server's prefix.
        const basePath = host === '' ? (serverBasePath ?? `/store/${slug}`) : storeBasePath(host, slug)
        return { slug, name, info, basePath, isCustomDomain: basePath === '' }
    }, [host, slug, serverBasePath, name, info])
    return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

function useStore(): StoreContextValue {
    const ctx = useContext(StoreContext)
    if (!ctx) throw new Error('useStore must be used within a StoreProvider')
    return ctx
}

export function useStoreContext(): StoreContextValue {
    return useStore()
}

/**
 * Build an in-store href that is correct for the current host. Pass a path
 * relative to the store root, with a leading slash:
 *
 *   const href = useStoreHref()
 *   href('/cart')              // "/cart" on a custom domain, "/store/spiritb/cart" otherwise
 *   href('/account/login')
 *   href('/')                  // store home
 *   href(`/${product.slug}`)
 */
export function useStoreHref(): (path: string) => string {
    const { basePath } = useStore()
    return useCallback(
        (path: string) => {
            const clean = path === '/' ? '' : path.startsWith('/') ? path : `/${path}`
            return `${basePath}${clean}` || '/'
        },
        [basePath],
    )
}
