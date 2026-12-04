// lib/auth/routes.ts
// Auth route URLs in one place so provider-specific paths stay swappable. Importers must not hardcode these literals.
export const LOGIN_URL = '/auth/login'
export const LOGOUT_URL = '/auth/logout'
export const SIGNUP_URL = '/auth/sign-up'
export const CALLBACK_PATH = '/auth/callback'

/** Prefix the provider's middleware owns (login/logout/callback handshake). */
export const AUTH_ROUTE_PREFIX = '/auth/'

/**
 * Login URL that returns the user to `returnTo` after authenticating. The auth
 * middleware reads ?returnTo and threads it through the provider handshake, so
 * any gate that wants the user back where they started must use this rather than
 * a bare LOGIN_URL redirect. `returnTo` must be an app-relative path.
 */
export function loginUrlWithReturn(returnTo: string): string {
    return `${LOGIN_URL}?returnTo=${encodeURIComponent(returnTo)}`
}

function looksLikeHost(path: string): boolean {
    // Anything a browser would treat as starting a host rather than a path.
    return !path.startsWith('/') || path.startsWith('//') || path.startsWith('/\\')
}

/**
 * Sanitize an untrusted return path to a same-origin relative path, defeating open
 * redirects via absolute (scheme), protocol-relative (//host) or backslash-normalised
 * (/\host) URLs, including URL-encoded forms (%5C, %2F) that a browser normalises at
 * navigation time. Returns `fallback` for anything else.
 */
export function sanitizeRelativePath(value: unknown, fallback: string): string {
    if (typeof value !== 'string') return fallback
    if (looksLikeHost(value)) return fallback
    let decoded: string
    try {
        decoded = decodeURIComponent(value)
    } catch {
        return fallback
    }
    if (looksLikeHost(decoded)) return fallback
    // Browsers strip tab/CR/LF from URLs, so "/\t/evil.com" navigates to evil.com. Refuse any
    // control character, raw or encoded, and confirm the result resolves on the same origin.
    if (CONTROL_CHAR.test(value) || CONTROL_CHAR.test(decoded)) return fallback
    if (new URL(value, SAME_ORIGIN_PROBE).origin !== SAME_ORIGIN_PROBE) return fallback
    return value
}

const CONTROL_CHAR = /[\u0000-\u001f\u007f]/
const SAME_ORIGIN_PROBE = 'https://same-origin.invalid'
