/**
 * Host classification shared by the middleware (proxy.ts) and server components.
 *
 * A "platform host" is the menengai.cloud family or local dev. Anything else is a
 * merchant's own custom domain, where the storefront is white-labelled: the
 * internal store slug must never appear in a URL, so in-store links are bare
 * ("/cart") rather than slug-prefixed ("/store/{slug}/cart").
 */
import { isStaging } from '@mcloud/merchant/deploy-env'

/**
 * Platform apex domains. Migrating menengai.cloud → mcloud.co.ke; both point at
 * prod during the transition, so either (and any subdomain) counts as a platform
 * host. Drop menengai.cloud here once the migration completes.
 */
const PLATFORM_APEX_DOMAINS = ['mcloud.co.ke'] as const

export function isPlatformHost(host: string): boolean {
    return (
        PLATFORM_APEX_DOMAINS.some(
            (apex) => host === apex || host.endsWith(`.${apex}`),
        ) ||
        host.includes('localhost') ||
        host.includes('192.168.1.') ||
        host.includes('127.0.0.1')
    )
}

/** Inverse of {@link isPlatformHost}: served from the merchant's own domain. */
export function isCustomDomainHost(host: string): boolean {
    return !isPlatformHost(host)
}

/** Local dev / LAN host — never redirect off of these (no real custom domain exists). */
export function isLocalHost(host: string): boolean {
    return (
        host.includes('localhost') ||
        host.includes('127.0.0.1') ||
        host.includes('192.168.1.')
    )
}

/**
 * Whether a platform-host store URL should 308 to the store's custom domain (white-label).
 * `rest` is the path after the slug. The Editor preview (`/-preview`) is the exception: the
 * Editor frames it from the platform host, and both `frame-ancestors 'self'` and the
 * same-origin postMessage checks need it to stay there. It is noindex and token-gated.
 * Staging never redirects: it shares the database, so the custom domain is the live site.
 */
export function redirectsToCustomDomain(
    host: string,
    customDomain: string | null,
    rest: string,
    deployEnv: string | undefined = process.env.NEXT_PUBLIC_DEPLOY_ENV,
): boolean {
    if (!customDomain || isLocalHost(host) || isStaging(deployEnv)) return false
    return !(rest === '/-preview' || rest.startsWith('/-preview/'))
}

/**
 * The in-store link prefix a cached store page is rendered with, decided from the store alone (a cached
 * page cannot read the request's host). A store with a custom domain it may still use is only ever
 * served there (the proxy 308s the platform host to it), so its links are bare: "/tic-tac". Everyone
 * else, and every staging or development build (where the platform host keeps serving it), gets
 * "/store/<slug>". The Editor preview is framed from the platform host: pass `preview`.
 * StoreProvider still corrects React links from the real host in the browser.
 */
export function storeLinkBase(input: {
    slug: string
    customDomain: string | null
    domainServed: boolean
    preview?: boolean
    deployEnv?: string
    nodeEnv?: string
}): string {
    const { deployEnv = process.env.NEXT_PUBLIC_DEPLOY_ENV, nodeEnv = process.env.NODE_ENV } = input
    const ownDomain = !!input.customDomain && input.domainServed && !input.preview && !isStaging(deployEnv) && nodeEnv === 'production'
    return ownDomain ? '' : `/store/${input.slug}`
}

/**
 * URL prefix for in-store links given the current host + slug. Empty on a custom
 * domain; "/store/{slug}" on the platform host. Never has a trailing slash.
 */
export function storeBasePath(host: string, slug: string): string {
    return isCustomDomainHost(host) ? '' : `/store/${slug}`
}

/**
 * Absolute origin of the merchant web app (where /org/* lives). The storefront
 * runs on its own / custom domains, so any link into merchant settings must be
 * absolute — a relative redirect would stay on the storefront host. Derived from
 * NEXT_PUBLIC_WEB_ORIGIN, else https://mcloud.co.ke. No trailing slash.
 */
export function webAppOrigin(): string {
    // NEXT_PUBLIC_API_BASE_URL used to be a fallback here. It is not any more: in production it held
    // the STOREFRONT's origin, so a missing NEXT_PUBLIC_WEB_ORIGIN would have sent every web link
    // (sign-in, billing, payments) to the wrong app.
    const explicit = process.env.NEXT_PUBLIC_WEB_ORIGIN
    if (explicit) return new URL(explicit).origin
    return 'https://mcloud.co.ke'
}

/**
 * Absolute URL on the web app for a path that only it serves (login/logout, the org
 * hub, billing, the marketing site). Settings pages run on the platform host, so a
 * bare "/auth/logout" would 404 here. Client-safe: reads only NEXT_PUBLIC_* config.
 */
export function webUrl(path: string): string {
    return new URL(path, webAppOrigin()).toString()
}

/** Origin of the platform host that serves /org/* (settings). Not a merchant custom domain. */
export function platformOrigin(): string {
    return process.env.NEXT_PUBLIC_SITE_ORIGIN ?? 'https://app.mcloud.co.ke'
}
