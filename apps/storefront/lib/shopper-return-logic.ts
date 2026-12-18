// Where a shopper lands after Google sign-in (pure; the /api/shopper/google route wires it up).
// Google always returns to the platform host; a custom domain gets the session by ticket handoff.

/** An absolute http(s) URL, or null. Relative, protocol-relative and javascript: URLs are refused. */
export function parseReturn(raw: string | null): URL | null {
    if (!raw || !/^https?:\/\//i.test(raw)) return null
    try {
        const url = new URL(raw)
        return url.protocol === 'https:' || url.protocol === 'http:' ? url : null
    } catch {
        return null
    }
}

/**
 * `domainSlug` is the slug of the active store whose custom domain is `url`'s host (null when none).
 * Staging shares the database, so a custom domain there is the live site: it never hands off and
 * maps the return onto the platform's /store/<slug> path instead. `bound` says the sign-in started on
 * that domain's /api/shopper/start, which ties it to the browser; without it there is no handoff.
 */
export function decideReturn(
    url: URL | null,
    ctx: { platformOrigin: string; domainSlug: string | null; allowCustomDomains: boolean; bound: boolean },
): { url: string; handoffHost: string | null } {
    const home = { url: `${ctx.platformOrigin}/`, handoffHost: null }
    if (!url) return home
    if (url.origin === ctx.platformOrigin) return { url: url.href, handoffHost: null }
    if (!ctx.domainSlug) return home
    if (!ctx.allowCustomDomains) {
        const rest = url.pathname === '/' ? '' : url.pathname
        return { url: `${ctx.platformOrigin}/store/${ctx.domainSlug}${rest}${url.search}`, handoffHost: null }
    }
    if (url.protocol === 'https:' && ctx.bound) return { url: url.href, handoffHost: url.host }
    return home
}
