// The Reach terms tick under the sign-in form. Pure; ShopperSignIn uses it.
// The shopper ticks before signing in; once sign-in completes and the server says the identity still
// needs the terms, the panel records acceptance itself, so there is no separate step. Google leaves
// the page, so the tick rides along in sessionStorage under TERMS_TICK_KEY.

export const TERMS_TICK_KEY = 'mc-reach-terms-ticked'

export function shouldAutoAccept(s: { pendingTerms: boolean; ticked: boolean }): boolean {
    return s.pendingTerms && s.ticked
}
