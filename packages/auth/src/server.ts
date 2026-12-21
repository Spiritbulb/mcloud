// The public auth API the app calls. Apps call these, never the WorkOS SDK directly.
// The provider is WorkOS with legacy Auth0 linking (./index, AGENTS.md "Identity").
import { cache } from 'react'
import type { NextRequest } from 'next/server'
import { bearerToken } from './bearer'
import { provider } from './index'
import type { AuthSession, AuthUser, MiddlewarePrep } from './types'

// One cookie-session resolution per server render or server action: the layout, the page and the
// helpers under them all ask, and the answer cannot change within a request. (Outside a React
// request, e.g. in a route handler, cache() does not memoise; those pass `req` anyway.)
const requestSession = cache(() => provider.getSession())

/** Resolve the current session. Pass `req` from API routes / middleware. */
export function getSession(req?: NextRequest): Promise<AuthSession | null> {
    return req ? provider.getSession(req) : requestSession()
}

/** Resolve a session from a raw provider access token (bearer / handoff verify). */
export function getSessionFromToken(accessToken: string): Promise<AuthSession | null> {
    return provider.getSessionFromToken(accessToken)
}

/** Establish a cookie session from an existing WorkOS token pair (SSO handoff). */
export function createSessionFromTokens(
    tokens: { accessToken: string; refreshToken: string },
    req: NextRequest,
): Promise<AuthUser | null> {
    return provider.createSessionFromTokens(tokens, req)
}

/** Current user, or null. Convenience over getSession(). */
export async function getCurrentUser(req?: NextRequest): Promise<AuthUser | null> {
    const session = await getSession(req)
    return session?.user ?? null
}

/**
 * Resolve a session for non-cookie clients (the mobile app) from the `Authorization: Bearer <token>`
 * header. Returns null when the header is missing or the token is invalid. Used by /api/mobile/*.
 */
export async function getMobileSession(req: NextRequest): Promise<AuthSession | null> {
    const token = bearerToken(req.headers.get('authorization'))
    return token ? provider.getSessionFromToken(token) : null
}

/** Resolve session + middleware headers once per request, for the app middleware. */
export function prepareMiddleware(req: NextRequest): Promise<MiddlewarePrep> {
    return provider.prepareMiddleware(req)
}
