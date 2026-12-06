// @mcloud/auth/standalone
// Session API for apps that only need WorkOS identity (nuru). No legacy Auth0
// linking and AuthUser.id is always the WorkOS user id. Never import ./index,
// ./legacy-link or the db package from here: standalone-imports.test.ts pins it.
import type { NextRequest } from 'next/server'
import { bearerToken } from './bearer'
import { createWorkosProvider } from './providers/workos'
import type { AuthSession, MiddlewarePrep } from './types'

const provider = createWorkosProvider({ canonicalId: 'workos' })

/** Resolve the current session. Pass `req` from API routes / middleware. */
export function getSession(req?: NextRequest): Promise<AuthSession | null> {
    return provider.getSession(req)
}

/** Resolve a session from a raw provider access token (bearer). */
export function getSessionFromToken(accessToken: string): Promise<AuthSession | null> {
    return provider.getSessionFromToken(accessToken)
}

/** Resolve a session from the `Authorization: Bearer <token>` header; null when missing or invalid. */
export async function getMobileSession(req: NextRequest): Promise<AuthSession | null> {
    const token = bearerToken(req.headers.get('authorization'))
    return token ? provider.getSessionFromToken(token) : null
}

/** Resolve session + middleware headers once per request, for the app middleware. */
export function prepareMiddleware(req: NextRequest): Promise<MiddlewarePrep> {
    return provider.prepareMiddleware(req)
}
