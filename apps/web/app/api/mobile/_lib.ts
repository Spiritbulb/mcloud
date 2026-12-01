// Shared helpers for /api/mobile/* route handlers.
// Every mobile endpoint is bearer-authenticated (WorkOS access token) and returns
// JSON. proxy.ts already adds CORS + bypasses tenant logic for /api/*.

import { getMobileSession } from '@mcloud/auth/server'
import { ensureUserRow } from '@mcloud/auth/callback'
import type { AuthUser } from '@mcloud/auth/types'
import { isCustomerToken, verifyCustomerToken } from '@mcloud/db/customer-token'
import { shopperAccess } from '@/lib/reach/shop-logic'
import { ensureShopper, type Shopper } from '@/lib/reach/shopper'
import { NextResponse, type NextRequest } from 'next/server'

/** JSON error response. */
export function fail(status: number, error: string) {
    return NextResponse.json({ error }, { status })
}

/**
 * Resolve the mobile user from the bearer token, or return a 401 response.
 * Usage:
 *   const auth = await requireMobileUser(req)
 *   if (auth instanceof NextResponse) return auth
 *   const { user } = auth
 */
export async function requireMobileUser(
    req: NextRequest,
): Promise<{ user: AuthUser } | NextResponse> {
    const session = await getMobileSession(req)
    if (!session?.user) return fail(401, 'Unauthorized')
    // Mobile has no login callback, so provision the users row here (idempotent)
    // before any handler writes rows that FK to users.id (org/store creation).
    if (needsUserRow(session.user)) {
        await ensureUserRow(session.user)
        rowWritten.set(session.user.id, { profile: profileOf(session.user), at: Date.now() })
    }
    return { user: session.user }
}

// The users row only changes when the profile does, so this instance writes it at most every few
// minutes per user instead of on every request.
const USER_ROW_TTL_MS = 10 * 60 * 1000
const rowWritten = new Map<string, { profile: string; at: number }>()
const profileOf = (u: AuthUser) => JSON.stringify([u.email, u.name, u.avatarUrl])

function needsUserRow(user: AuthUser): boolean {
    if (user.unlinked) return true // ensureUserRow skips these; never remember them
    const last = rowWritten.get(user.id)
    if (!last || last.profile !== profileOf(user) || Date.now() - last.at > USER_ROW_TTL_MS) {
        if (rowWritten.size > 5000) rowWritten.clear()
        return true
    }
    return false
}

/**
 * Resolve the Reach shopper from a Supabase bearer token (not WorkOS), or return a 401 response.
 * The shopper's identity comes only from the verified token, never from the request body.
 */
export async function requireReachShopper(req: NextRequest): Promise<{ shopper: Shopper } | NextResponse> {
    const header = req.headers.get('authorization') ?? ''
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : ''
    const user = token ? await verifyCustomerToken(token) : null
    if (!user) return fail(401, 'Unauthorized')
    // History and customers are matched by email: an unconfirmed address proves nothing.
    if (shopperAccess(user) === 'unconfirmed') return fail(403, 'Confirm your email first. We sent you a link.')
    const shopper = await ensureShopper(user)
    if (!shopper) return fail(500, 'Could not load your account')
    return { shopper }
}

/**
 * For the read-only catalog routes both apps share (areas, products): a WorkOS mobile user or a
 * Reach shopper. Old Reach builds send WorkOS tokens for buyers; new ones send Supabase tokens.
 */
export async function requireMobileUserOrShopper(req: NextRequest): Promise<{ ok: true } | NextResponse> {
    // A shopper token goes straight to Supabase: trying it as a WorkOS token first always fails and
    // can make the WorkOS key set be fetched again (it carries a key id WorkOS doesn't have).
    const header = req.headers.get('authorization') ?? ''
    if (header.startsWith('Bearer ') && isCustomerToken(header.slice(7).trim())) {
        const shopper = await requireReachShopper(req)
        return shopper instanceof NextResponse ? shopper : { ok: true }
    }
    const session = await getMobileSession(req)
    if (session?.user) return { ok: true }
    const shopper = await requireReachShopper(req)
    return shopper instanceof NextResponse ? shopper : { ok: true }
}
