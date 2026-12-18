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
