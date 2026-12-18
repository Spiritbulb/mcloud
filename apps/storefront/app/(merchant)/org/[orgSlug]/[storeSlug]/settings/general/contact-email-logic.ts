// The store's public contact email (settings.contact.email). The checkout's "don't see your
// area?" line links to it with mailto:, so only a plain address is stored.

const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[a-z]{2,}$/i

/** A trimmed, lower-cased address, null to clear it, or an error to show the merchant. */
export function parseContactEmail(input: unknown): { email: string | null } | { error: string } {
    if (input === null || input === undefined) return { email: null }
    if (typeof input !== 'string') return { error: 'Enter an email address.' }
    const email = input.trim().toLowerCase()
    if (!email) return { email: null }
    if (email.length > 254 || !EMAIL.test(email)) return { error: 'Enter a valid email address, like orders@yourshop.co.ke.' }
    return { email }
}

/** The email stored in a store's settings, or '' when there is none. */
export function contactEmailOf(settings: unknown): string {
    const contact = isRecord(settings) ? settings.contact : undefined
    const email = isRecord(contact) ? contact.email : undefined
    return typeof email === 'string' ? email : ''
}

/** `settings` with contact.email set (or removed), keeping every other contact field. */
export function withContactEmail(settings: unknown, email: string | null): Record<string, unknown> {
    const current = isRecord(settings) ? settings : {}
    const contact = { ...(isRecord(current.contact) ? current.contact : {}) }
    if (email) contact.email = email
    else delete contact.email
    return { ...current, contact }
}

function isRecord(v: unknown): v is Record<string, unknown> {
    return !!v && typeof v === 'object' && !Array.isArray(v)
}
