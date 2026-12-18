// Pure helpers for shopper sign-in (no Next imports). shopper.ts wires them to WorkOS.
import { createHmac, timingSafeEqual } from 'node:crypto'

export const SHOPPER_COOKIE = 'mc-shopper'
export const SHOPPER_STATE_COOKIE = 'mc-shopper-state'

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

function mac(payload: string, secret: string): Buffer {
    return createHmac('sha256', secret).update(payload).digest()
}

export function signState(p: { returnTo: string; nonce: string; exp: number }, secret: string): string {
    const payload = b64url(Buffer.from(JSON.stringify(p)))
    return `${payload}.${b64url(mac(payload, secret))}`
}

export function readState(
    state: string,
    secret: string,
    nowMs: number,
): { returnTo: string; nonce: string } | null {
    const parts = state.split('.')
    if (parts.length !== 2) return null
    const [payload, sig] = parts
    const given = Buffer.from(sig, 'base64url')
    const want = mac(payload, secret)
    if (given.length !== want.length || !timingSafeEqual(given, want)) return null
    try {
        const p = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
        if (typeof p?.returnTo !== 'string' || typeof p?.nonce !== 'string' || typeof p?.exp !== 'number') return null
        if (nowMs > p.exp) return null
        return { returnTo: p.returnTo, nonce: p.nonce }
    } catch {
        return null
    }
}

/** An expired access token in a valid cookie (`invalid_jwt`) is refreshed; any other failure is signed out. */
export function sessionOutcome(auth: { authenticated: boolean; reason?: string }): 'ok' | 'refresh' | 'signed-out' {
    if (auth.authenticated) return 'ok'
    return auth.reason === 'invalid_jwt' ? 'refresh' : 'signed-out'
}
