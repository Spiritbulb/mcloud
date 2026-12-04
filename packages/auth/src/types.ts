// lib/auth/types.ts
// Provider-agnostic auth shapes. Nothing here knows about a specific provider — the
// active provider adapter (lib/auth/providers/*) maps its native session into these.
import type { NextRequest, NextResponse } from 'next/server'

export interface AuthUser {
    /** Canonical user id — the primary key used across the DB (users.id and all FKs). */
    id: string
    email: string
    name?: string
    avatarUrl?: string | null
    /**
     * True when linking this account to its legacy row failed, so `id` is the raw provider id and
     * may not match the user's existing rows. Never mirror such a user into `users`.
     */
    unlinked?: boolean
}

export interface AuthSession {
    user: AuthUser
}

/**
 * Result of resolving auth state inside the app's middleware. Some providers
 * (WorkOS) must run once per request to refresh the session and inject headers
 * that downstream server code reads; a cookie-only provider would not need this.
 */
export interface MiddlewarePrep {
    /** Session resolved for in-middleware gating (e.g. /admin guards). */
    session: AuthSession | null
    /** Headers to forward on the downstream request so server reads see the session. */
    requestHeaders?: Headers
    /** Apply provider response headers (e.g. refreshed-session Set-Cookie) before returning. */
    finalize: (res: NextResponse) => NextResponse
}

/**
 * Tokens minted by a native (non-browser) authentication, e.g. the mobile
 * magic-code flow. Same shape the mobile app already stores from OAuth: a
 * provider access token (JWT, verified downstream via getSessionFromToken),
 * a refresh token, and the access token's lifetime in seconds.
 */
export interface NativeAuthTokens {
    accessToken: string
    refreshToken: string
    /** Access-token lifetime in seconds, derived from the JWT `exp` claim. */
    expiresIn: number
    user: AuthUser
}

/** A past login, surfaced in the account "Recent login activity" list. */
export interface LoginEvent {
    id: string
    device: string
    location: string
    lastActive: string
    current: boolean
}

/**
 * The contract every auth provider adapter implements. Swapping providers
 * means writing one of these and changing the export in index.ts.
 */
/** One account at the identity provider, as the admin tools see it. `id` is the canonical AuthUser.id. */
export interface IdentityUser {
    /** AuthUser.id: the legacy external id when linked, otherwise the provider id. */
    id: string
    email: string
    name?: string
    createdAt: string
    lastSignInAt: string | null
}

