// Pure helpers for shopper sign-in (no Next imports). shopper.ts wires them to WorkOS.
import { createHmac, timingSafeEqual } from 'node:crypto'
export { SHOPPER_HINT_COOKIE, hasShopperHint } from './shopper-hint'

export const SHOPPER_COOKIE = 'mc-shopper'
export const SHOPPER_STATE_COOKIE = 'mc-shopper-state'
/** The hint's options: the session's, except script-readable. */
export function shopperHintCookieOptions(host: string) {
    return { ...shopperCookieOptions(host), httpOnly: false as const }
}

const THIRTY_DAYS = 60 * 60 * 24 * 30

/** Host-only (no `domain`) so a shopper session never leaks across store domains. */
export function shopperCookieOptions(host: string): {
    httpOnly: true
    sameSite: 'lax'
    secure: boolean
    path: '/'
    maxAge: number
} {
    const hostname = host.split(':')[0].toLowerCase()
    const local = hostname === 'localhost' || hostname === '127.0.0.1'
    return { httpOnly: true, sameSite: 'lax', secure: !local, path: '/', maxAge: THIRTY_DAYS }
}

export function normalizeShopperEmail(raw: unknown): string | null {
    if (typeof raw !== 'string') return null
    const email = raw.trim().toLowerCase()
    if (!email || email.length > 254 || /\s/.test(email)) return null
    const parts = email.split('@')
    if (parts.length !== 2) return null
    const [local, domain] = parts
    if (!local || !domain.includes('.') || domain.startsWith('.') || domain.endsWith('.')) return null
    return email
}

function b64url(buf: Buffer): string {
    return buf.toString('base64url')
}

/**
 * Each token kind signs with its own key derived from the secret, so an OAuth state can never
 * verify as a session, or a session as a state.
 */
type Purpose = 'mc-shopper-state-v1' | 'mc-shopper-scoped-v1'

function mac(payload: string, secret: string, purpose: Purpose): Buffer {
    const key = createHmac('sha256', secret).update(purpose).digest()
    return createHmac('sha256', key).update(payload).digest()
}

function verified(payload: string, sig: string, secret: string, purpose: Purpose): boolean {
    const given = Buffer.from(sig, 'base64url')
    const want = mac(payload, secret, purpose)
    return given.length === want.length && timingSafeEqual(given, want)
}

/** sha256 hex of the browser-binding cookie a custom-domain sign-in starts with (`/api/shopper/start`). */
export function isShopperBindHash(v: unknown): v is string {
    return typeof v === 'string' && /^[0-9a-f]{64}$/.test(v)
}

/** `bind` ties a custom-domain sign-in to the browser that started it; absent on the platform host. */
export function signState(p: { returnTo: string; nonce: string; exp: number; bind?: string }, secret: string): string {
    const payload = b64url(Buffer.from(JSON.stringify(p)))
    return `${payload}.${b64url(mac(payload, secret, 'mc-shopper-state-v1'))}`
}

export function readState(
    state: string,
    secret: string,
    nowMs: number,
): { returnTo: string; nonce: string; bind?: string } | null {
    const parts = state.split('.')
    if (parts.length !== 2) return null
    const [payload, sig] = parts
    if (!verified(payload, sig, secret, 'mc-shopper-state-v1')) return null
    try {
        const p = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
        if (typeof p?.returnTo !== 'string' || typeof p?.nonce !== 'string' || typeof p?.exp !== 'number') return null
        if (nowMs > p.exp) return null
        if (p.bind !== undefined && !isShopperBindHash(p.bind)) return null
        return p.bind === undefined ? { returnTo: p.returnTo, nonce: p.nonce } : { returnTo: p.returnTo, nonce: p.nonce, bind: p.bind }
    } catch {
        return null
    }
}

export const SCOPED_SESSION_PREFIX = 's1.'
export const SCOPED_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000

/**
 * A shopper session good for one store only. Custom domains get this instead of the WorkOS sealed
 * session: a merchant controls their domain's DNS and could log its cookies, and the sealed session
 * would sign the shopper in to every store. Not refreshable; the shopper signs in again after it expires.
 */
export function signScopedSession(
    p: { userId: string; email: string; storeId: string; exp: number },
    secret: string,
): string {
    const payload = b64url(Buffer.from(JSON.stringify(p)))
    return `${SCOPED_SESSION_PREFIX}${payload}.${b64url(mac(payload, secret, 'mc-shopper-scoped-v1'))}`
}

export function readScopedSession(
    token: string,
    secret: string,
    nowMs: number,
): { userId: string; email: string; storeId: string } | null {
    if (!token.startsWith(SCOPED_SESSION_PREFIX)) return null
    const parts = token.slice(SCOPED_SESSION_PREFIX.length).split('.')
    if (parts.length !== 2) return null
    const [payload, sig] = parts
    if (!verified(payload, sig, secret, 'mc-shopper-scoped-v1')) return null
    try {
        const p = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
        if (typeof p?.userId !== 'string' || typeof p?.storeId !== 'string' || typeof p?.exp !== 'number') return null
        const email = normalizeShopperEmail(p?.email)
        if (!p.userId || !p.storeId || !email || nowMs >= p.exp) return null
        return { userId: p.userId, email, storeId: p.storeId }
    } catch {
        return null
    }
}

/** An expired access token in a valid cookie (`invalid_jwt`) is refreshed; any other failure is signed out. */
export function sessionOutcome(auth: { authenticated: boolean; reason?: string }): 'ok' | 'refresh' | 'signed-out' {
    if (auth.authenticated) return 'ok'
    return auth.reason === 'invalid_jwt' ? 'refresh' : 'signed-out'
}
