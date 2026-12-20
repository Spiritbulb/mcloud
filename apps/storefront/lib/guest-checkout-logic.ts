// Guest checkout: whether a store takes orders from shoppers who are not signed in, and the email a
// guest must give so the receipt and later messages about the order reach them. Pure.
//
// The setting lives in stores.settings.checkout.guestCheckout. It is on unless the store turned it
// off, so stores that never touched it keep taking guest orders.

const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[a-z]{2,}$/i

/** Whether the store lets shoppers check out without signing in. On unless explicitly false. */
export function guestCheckoutAllowed(settings: unknown): boolean {
    const checkout = isRecord(settings) ? settings.checkout : undefined
    return !(isRecord(checkout) && checkout.guestCheckout === false)
}

/** `settings` with checkout.guestCheckout set, keeping every other field. */
export function withGuestCheckout(settings: unknown, allowed: boolean): Record<string, unknown> {
    const current = isRecord(settings) ? settings : {}
    const checkout = { ...(isRecord(current.checkout) ? current.checkout : {}), guestCheckout: allowed }
    return { ...current, checkout }
}

/** A guest's email, trimmed and lower-cased, or null when it is missing or not an address. */
export function parseGuestEmail(input: unknown): string | null {
    if (typeof input !== 'string') return null
    const email = input.trim().toLowerCase()
    if (!email || email.length > 254 || !EMAIL.test(email)) return null
    return email
}

function isRecord(v: unknown): v is Record<string, unknown> {
    return !!v && typeof v === 'object' && !Array.isArray(v)
}
