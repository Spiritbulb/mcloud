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
