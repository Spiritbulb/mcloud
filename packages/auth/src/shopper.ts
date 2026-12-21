// @mcloud/auth/shopper
// Storefront shopper sign-in on a separate WorkOS environment. Reads only
// SHOPPER_WORKOS_*; never the merchant WORKOS_* vars, the `wos-session` cookie or
// ./providers/workos. shopper-imports.test.ts pins that import graph.
import { cookies, headers } from 'next/headers'
import type { NextResponse } from 'next/server'
import { WorkOS } from '@workos-inc/node'
import {
    SCOPED_SESSION_PREFIX,
    SCOPED_SESSION_TTL_MS,
    SHOPPER_COOKIE,
    SHOPPER_HINT_COOKIE,
    shopperHintCookieOptions,
    normalizeShopperEmail,
    readScopedSession,
    sessionOutcome,
    shopperCookieOptions,
    signScopedSession,
} from './shopper-logic'

/** `storeId` is null for the global WorkOS session (platform host), else the one store a scoped session is good for. */
export type ShopperSession = { userId: string; email: string; storeId: string | null }

/** A verified sign-in: the sealed WorkOS session plus who it is (email lowercased). */
export type ShopperSignIn = { sealedSession: string; userId: string; email: string }

/** Thrown when any SHOPPER_WORKOS_* variable is missing; routes map it to 503. */
export class ShopperAuthNotConfigured extends Error {
    constructor() {
        super('Shopper sign-in is not configured')
        this.name = 'ShopperAuthNotConfigured'
    }
}

type Config = { apiKey: string; clientId: string; cookiePassword: string }

function config(): Config {
    const apiKey = process.env.SHOPPER_WORKOS_API_KEY
    const clientId = process.env.SHOPPER_WORKOS_CLIENT_ID
    const cookiePassword = process.env.SHOPPER_WORKOS_COOKIE_PASSWORD
    if (!apiKey || !clientId || !cookiePassword) throw new ShopperAuthNotConfigured()
    return { apiKey, clientId, cookiePassword }
}

let client: { key: string; workos: WorkOS } | null = null

function workos(c: Config): WorkOS {
    const key = `${c.apiKey}|${c.clientId}`
    if (!client || client.key !== key) client = { key, workos: new WorkOS(c.apiKey, { clientId: c.clientId }) }
    return client.workos
}

/** The secret `signState`/`readState` use (the cookie password). */
export function shopperStateSecret(): string {
    return config().cookiePassword
}

/** A session cookie value good only for `storeId`, for custom domains (never the sealed WorkOS session). */
export function scopedSessionToken(p: { userId: string; email: string; storeId: string }): string {
    return signScopedSession({ ...p, exp: Date.now() + SCOPED_SESSION_TTL_MS }, config().cookiePassword)
}

export async function sendShopperCode(email: string): Promise<void> {
    const c = config()
    await workos(c).userManagement.createMagicAuth({ email })
}

type Authed = { user: { id: string; email: string; emailVerified: boolean }; sealedSession?: string }

function sealed(r: Authed): ShopperSignIn | null {
    if (!r.user.emailVerified || !r.sealedSession) return null
    const email = normalizeShopperEmail(r.user.email)
    return email ? { sealedSession: r.sealedSession, userId: r.user.id, email } : null
}

export async function verifyShopperCode(email: string, code: string): Promise<ShopperSignIn | null> {
    const c = config()
    try {
        const r = await workos(c).userManagement.authenticateWithMagicAuth({
            clientId: c.clientId,
            email,
            code,
            session: { sealSession: true, cookiePassword: c.cookiePassword },
        })
        return sealed(r)
    } catch {
        return null
    }
}

export function googleAuthorizationUrl(o: { redirectUri: string; state: string }): string {
    const c = config()
    return workos(c).userManagement.getAuthorizationUrl({
        provider: 'GoogleOAuth',
        clientId: c.clientId,
        redirectUri: o.redirectUri,
        state: o.state,
    })
}

export async function exchangeGoogleCode(code: string): Promise<ShopperSignIn | null> {
    const c = config()
    try {
        const r = await workos(c).userManagement.authenticateWithCode({
            clientId: c.clientId,
            code,
            session: { sealSession: true, cookiePassword: c.cookiePassword },
        })
        return sealed(r)
    } catch {
        return null
    }
}

function toSession(user: { id: string; email: string; emailVerified: boolean }): ShopperSession | null {
    if (!user.emailVerified) return null
    const email = normalizeShopperEmail(user.email)
    return email ? { userId: user.id, email, storeId: null } : null
}

/**
 * Current shopper, or null. A store-scoped (`s1.`) cookie is read as is and never refreshed; the WorkOS
 * session may refresh, so call this only from a route handler or server action: the cookie must be written back.
 */
export async function getShopperSession(): Promise<ShopperSession | null> {
    const store = await cookies()
    const sessionData = store.get(SHOPPER_COOKIE)?.value
    if (!sessionData) return null
    const c = config()
    if (sessionData.startsWith(SCOPED_SESSION_PREFIX)) {
        return readScopedSession(sessionData, c.cookiePassword, Date.now())
    }
    try {
        const session = workos(c).userManagement.loadSealedSession({ sessionData, cookiePassword: c.cookiePassword })
        const auth = await session.authenticate()
        const outcome = sessionOutcome(auth)
        if (outcome === 'signed-out') return null
        if (auth.authenticated) return toSession(auth.user)
        const refreshed = await session.refresh({ cookiePassword: c.cookiePassword })
        if (!refreshed.authenticated) return null
        if (refreshed.sealedSession) {
            try {
                // Contract: call getShopperSession only from a route handler or server action. A refresh
                // rotates the refresh token, so the new sealed session must be written back; if this write
                // fails the shopper is signed out on their next request.
                store.set(SHOPPER_COOKIE, refreshed.sealedSession, shopperCookieOptions((await headers()).get('host') ?? ''))
            } catch {
                console.warn('[shopper] could not write refreshed session cookie; call getShopperSession only from a route handler or server action')
            }
        }
        return toSession(refreshed.user)
    } catch {
        return null
    }
}

export function setShopperCookie(res: NextResponse, sealedSession: string, host: string): void {
    res.cookies.set(SHOPPER_COOKIE, sealedSession, shopperCookieOptions(host))
    setShopperHint(res, host)
}

export function clearShopperCookie(res: NextResponse, host: string): void {
    res.cookies.set(SHOPPER_COOKIE, '', { ...shopperCookieOptions(host), maxAge: 0 })
    clearShopperHint(res, host)
}

/** The script-readable "may be signed in" hint (SHOPPER_HINT_COOKIE). */
export function setShopperHint(res: NextResponse, host: string): void {
    res.cookies.set(SHOPPER_HINT_COOKIE, '1', shopperHintCookieOptions(host))
}

export function clearShopperHint(res: NextResponse, host: string): void {
    res.cookies.set(SHOPPER_HINT_COOKIE, '', { ...shopperHintCookieOptions(host), maxAge: 0 })
}
