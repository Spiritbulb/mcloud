// Which session a shopper sign-in may set on this host (pure).
//
// The platform host gets the WorkOS sealed session, good in every store there. A custom domain is
// run by its merchant, who controls its DNS and could log its cookies, so it gets only a session
// scoped to its own store (`scopedSessionToken`), and only for the store the domain belongs to.

/**
 * `{ storeId: null }` = global session (platform host); `{ storeId }` = scoped to that store;
 * null = refuse (a custom domain that is not this store's).
 */
export function sessionScopeFor(o: {
    isPlatform: boolean
    domainStore: { id: string; slug: string } | null
    slug: string
}): { storeId: string | null } | null {
    if (o.isPlatform) return { storeId: null }
    if (!o.domainStore || o.domainStore.slug !== o.slug) return null
    return { storeId: o.domainStore.id }
}

/**
 * Whether this host may hold the global WorkOS session: exactly the platform origin's host, or a
 * real local-dev host. Exact matches only; `localhost.attacker.com` is a merchant's domain.
 */
export function issuesGlobalSession(host: string, platformOrigin: string): boolean {
    const h = host.toLowerCase()
    if (h === new URL(platformOrigin).host) return true
    const hostname = h.replace(/:\d+$/, '')
    return hostname === 'localhost' || hostname === '127.0.0.1' || /^192\.168\.1\.\d{1,3}$/.test(hostname)
}
