// Single-use handoff tickets (pure parts). shopper-ticket.ts stores and redeems them.
import { createHash } from 'node:crypto'

export const TICKET_TTL_MS = 60_000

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
