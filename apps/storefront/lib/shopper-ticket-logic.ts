// Single-use handoff tickets (pure parts). shopper-ticket.ts stores and redeems them.
import { createHash, timingSafeEqual } from 'node:crypto'

export const TICKET_TTL_MS = 60_000

/**
 * Host-only cookie set by /api/shopper/start on a custom domain. Its sha256 rides in the signed
 * OAuth state and on the ticket, so only the browser that started the sign-in can redeem it.
 */
export const SHOPPER_BIND_COOKIE = 'mc-shopper-bind'
export const BIND_TTL_SECONDS = 10 * 60

export function bindHash(cookie: string): string {
    return createHash('sha256').update(cookie).digest('hex')
}

/** Constant-time: does this browser's bind cookie hash to the one the ticket was made for? */
export function bindMatches(cookie: string | undefined, rowBindHash: string): boolean {
    if (!cookie || !/^[0-9a-f]{64}$/.test(rowBindHash)) return false
    const given = Buffer.from(bindHash(cookie), 'hex')
    const want = Buffer.from(rowBindHash, 'hex')
    return given.length === want.length && timingSafeEqual(given, want)
}

/** Only this hash is stored, so a database read cannot replay a ticket. */
export function ticketHash(token: string): string {
    return createHash('sha256').update(token).digest('hex')
}

/**
 * A ticket works only before it expires, on the host of the return URL it was made for, and only
 * when this platform origin made it. A victim's ticket URL relayed to another store's domain fails.
 */
export function ticketUsable(
    row: { origin: string; return_url: string; expires_at: string },
    ctx: { origin: string; host: string; nowMs: number },
): boolean {
    if (row.origin !== ctx.origin) return false
    const expires = Date.parse(row.expires_at)
    if (!Number.isFinite(expires) || ctx.nowMs >= expires) return false
    try {
        return new URL(row.return_url).host === ctx.host.toLowerCase()
    } catch {
        return false
    }
}
