// The sign-up section's rules: what counts as an email or WhatsApp number, how the merchant's
// export is written, and a per-instance rate limit for the public route. Pure (the limiter keeps
// its counts in memory, like the analytics beacon's).
import { whatsappDigits } from './section-context'

export type SignupKind = 'email' | 'whatsapp'

/**
 * The sign-up route takes JSON only. A plain cross-site <form> can only send text/plain,
 * urlencoded or multipart bodies, so this stops other sites from filling a store's list.
 */
export function isJsonRequest(contentType: string | null): boolean {
    return (contentType ?? '').split(';')[0].trim().toLowerCase() === 'application/json'
}

export function isSignupKind(v: unknown): v is SignupKind {
    return v === 'email' || v === 'whatsapp'
}

/** The value as stored (email lowercased, WhatsApp as wa.me digits), or null when it is not one. */
export function normaliseSignup(kind: unknown, raw: unknown): string | null {
    if (typeof raw !== 'string') return null
    if (kind === 'email') {
        const v = raw.trim().toLowerCase()
        if (v.length > 254 || !/^[^\s@<>"'(),;:\\]+@[^\s@<>"'(),;:\\]+\.[a-z]{2,}$/.test(v)) return null
        return v
    }
    if (kind === 'whatsapp') return whatsappDigits(raw.trim())
    return null
}

/** A CSV the merchant can open in a spreadsheet. Values that a spreadsheet would run as a formula are prefixed with '. */
export function signupsCsv(rows: { kind: string; value: string; created_at: string }[]): string {
    const cell = (v: string) => {
        const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v
        return `"${safe.replace(/"/g, '""')}"`
    }
    return ['kind,contact,signed_up', ...rows.map((r) => [r.kind, r.value, r.created_at].map(cell).join(','))].join('\r\n') + '\r\n'
}

const WINDOW_MS = 10 * 60 * 1000
const MAX_PER_WINDOW = 5
const hits = new Map<string, { count: number; resetAt: number }>()

/** Best effort, per server instance: at most 5 sign-ups per store and address in 10 minutes. */
export function allowSignup(storeId: string, ip: string, now: number = Date.now()): boolean {
    if (hits.size > 5000) for (const [k, b] of hits) if (b.resetAt <= now) hits.delete(k)
    const key = `${storeId}:${ip}`
    const b = hits.get(key)
    if (!b || b.resetAt <= now) {
        hits.set(key, { count: 1, resetAt: now + WINDOW_MS })
        return true
    }
    if (b.count >= MAX_PER_WINDOW) return false
    b.count += 1
    return true
}
