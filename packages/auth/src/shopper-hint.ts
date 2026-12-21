// The shopper sign-in hint, safe to import in the browser (no Node or Next imports).
// Readable by the page's script, unlike the session cookie: it says only "a shopper may be signed in
// here", so cached store pages skip the /auth/me call for everyone else. The server never trusts it.

export const SHOPPER_HINT_COOKIE = 'mc-shopper-in'

/** Does this document.cookie string carry the sign-in hint? */
export function hasShopperHint(cookieString: string): boolean {
    return cookieString.split(';').some((c) => c.trim().startsWith(`${SHOPPER_HINT_COOKIE}=`))
}
