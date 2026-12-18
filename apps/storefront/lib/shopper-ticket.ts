// Stores and redeems the tickets that hand a Google sign-in to a custom domain
// (migrations/20261218b_shopper_handoff_tickets.sql). Service role; callers are the
// /api/shopper/callback and /api/shopper/ticket routes. A ticket names who signed in and the one
// store the domain belongs to, plus the sha256 of the browser-binding cookie set where sign-in
// started; no bearer session is ever stored.
import { randomBytes } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@mcloud/db/server'
import { TICKET_TTL_MS, bindMatches, ticketHash, ticketUsable } from './shopper-ticket-logic'

export type TicketShopper = { userId: string; email: string; storeId: string }

type TicketRow = {
    user_id: string
    email: string
    store_id: string
    return_url: string
    origin: string
    bind_hash: string
    expires_at: string
}

// Untyped until sb-typegen picks up shopper_handoff_tickets; drop this cast then.
async function db(): Promise<SupabaseClient> {
    return (await createClient()) as unknown as SupabaseClient
}

/** Returns the raw ticket; only its hash is stored. `bindHash` is the sha256 of the starting browser's bind cookie. */
export async function createTicket(
    shopper: TicketShopper,
    returnUrl: string,
    origin: string,
    bindHash: string,
): Promise<string> {
    const admin = await db()
    const now = Date.now()
    await admin.from('shopper_handoff_tickets').delete().lt('expires_at', new Date(now - 60 * 60 * 1000).toISOString())
    const token = randomBytes(32).toString('base64url')
    const { error } = await admin.from('shopper_handoff_tickets').insert({
        token_hash: ticketHash(token),
        user_id: shopper.userId,
        email: shopper.email,
        store_id: shopper.storeId,
        return_url: returnUrl,
        origin,
        bind_hash: bindHash,
        expires_at: new Date(now + TICKET_TTL_MS).toISOString(),
    })
    if (error) throw new Error(`could not store shopper ticket: ${error.message}`)
    return token
}

/**
 * Deletes and returns in one statement, so two redemptions of one ticket cannot both succeed. Works
 * only in the browser holding the bind cookie the sign-in started with (`bindCookie`).
 */
export async function redeemTicket(
    token: string,
    origin: string,
    host: string,
    bindCookie: string | undefined,
): Promise<(TicketShopper & { returnUrl: string }) | null> {
    if (!token) return null
    const admin = await db()
    const { data, error } = await admin
        .from('shopper_handoff_tickets')
        .delete()
        .eq('token_hash', ticketHash(token))
        .select('user_id, email, store_id, return_url, origin, bind_hash, expires_at')
    if (error || !data?.length) return null
    const row = data[0] as TicketRow
    if (!ticketUsable(row, { origin, host, nowMs: Date.now() })) return null
    if (!bindMatches(bindCookie, row.bind_hash)) return null
    return { userId: row.user_id, email: row.email, storeId: row.store_id, returnUrl: row.return_url }
}
