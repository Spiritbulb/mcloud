// What the browser makes of the auth `me` answer. Pure; CustomerAuthContext uses it.
// A shopper with a session who has not yet accepted the Reach terms is NOT signed in as far as the
// store is concerned (the server refuses them too); they get `pendingTerms` so the sign-in panel
// shows the consent step.

export type ShopperAuthState = {
    user: { email: string } | null
    pendingTerms: { email: string } | null
}

export function authStateFromMe(body: { email?: string | null; needsTerms?: boolean } | null): ShopperAuthState {
    const email = body?.email
    if (!email) return { user: null, pendingTerms: null }
    return body.needsTerms ? { user: null, pendingTerms: { email } } : { user: { email }, pendingTerms: null }
}

/** sessionStorage key: this tab already asked `me` once without a hint. */
export const ME_ASKED_KEY = 'mc-shopper-me-asked'

/**
 * Should a page load ask the server who is signed in? Only when the hint cookie says someone may be,
 * or once per tab otherwise (a session from before the hint existed; `me` then sets the hint). Every
 * other visit is answered "signed out" without a request, so cached store pages cost nothing.
 */
export function shouldAskMe(hasHint: boolean, askedThisTab: boolean): boolean {
    return hasHint || !askedThisTab
}
