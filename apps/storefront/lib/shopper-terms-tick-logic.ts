// The Reach terms tick under the sign-in form. Pure; ShopperSignIn uses it.
// The shopper ticks before signing in; once sign-in completes and the server says the identity still
// needs the terms, the panel records acceptance itself, so there is no separate step. Google leaves
// the page, so the tick rides along in sessionStorage under TERMS_TICK_KEY.

export const TERMS_TICK_KEY = 'mc-reach-terms-ticked'

export function shouldAutoAccept(s: { pendingTerms: boolean; ticked: boolean }): boolean {
    return s.pendingTerms && s.ticked
}

/** How long a tick given before leaving for Google stays good. */
export const TICK_FLAG_TTL_MS = 10 * 60 * 1000

/** The flag's value: when the tick was given. Written only as the shopper leaves for Google. */
export function tickFlagValue(nowMs: number): string {
    return String(nowMs)
}

/** Whether a stored flag still counts. An abandoned attempt, or a value from an older build, never does. */
export function tickFlagFresh(raw: string | null, nowMs: number): boolean {
    if (!raw || !/^\d{12,}$/.test(raw)) return false
    const at = Number(raw)
    return nowMs >= at && nowMs - at < TICK_FLAG_TTL_MS
}
