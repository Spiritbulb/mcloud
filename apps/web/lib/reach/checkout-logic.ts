// Retry rules for the Reach checkout (SPI-10). A shopper whose payment poll timed out, who tapped
// Pay twice, or whose app resent the request must end up with one order, not two. Pure: the
// checkout (checkout.ts) does the database and PalPluss work.
import { createHash } from 'node:crypto'
import { normalizeKenyanPhone } from '@mcloud/merchant/payments'

/** How long an unpaid order can be picked up again by a request without an idempotency key. */
export const RESUME_WINDOW_MS = 15 * 60_000

/** A pending payment younger than this is still in flight; older ones are checked with PalPluss first. */
export const PAYMENT_SETTLE_MS = 15_000

const KEY_RE = /^[A-Za-z0-9_.:-]{8,100}$/

/**
 * The app's idempotency key: one per checkout attempt, kept until the order is paid, fails for good
 * or the cart changes. Missing is fine (older app builds); anything else that isn't a key is refused.
 */
export function readIdempotencyKey(value: unknown): { ok: true; key: string | null } | { ok: false } {
    if (value === undefined || value === null || value === '') return { ok: true, key: null }
    if (typeof value !== 'string' || !KEY_RE.test(value)) return { ok: false }
    return { ok: true, key: value }
}

/** Who placed an order, as stored on it: `u:` WorkOS buyer (old builds), `s:` shopper. */
export function payerTag(payer: { userId?: string; shopperId?: string }): string | null {
    if (payer.shopperId) return `s:${payer.shopperId}`
    if (payer.userId) return `u:${payer.userId}`
    return null
}

export interface CartShape {
    payer: string
    phone: string
    areaId: string
    address: string
    /** product id -> quantity, already merged */
    lines: Map<string, number>
}

/**
 * The same cart from the same person to the same place gives the same fingerprint, whatever order
 * the lines came in or how the phone number was written. Used to recognise a resent checkout.
 */
export function cartFingerprint(cart: CartShape): string {
    const lines = [...cart.lines].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([id, q]) => `${id}*${q}`)
    const canonical = [
        cart.payer,
        normalizeKenyanPhone(cart.phone) ?? cart.phone,
        cart.areaId,
        cart.address.toLowerCase(),
        lines.join(','),
    ].join('|')
    return createHash('sha256').update(canonical).digest('hex').slice(0, 32)
}

export type PaymentState = 'pending' | 'success' | 'failed' | 'cancelled' | 'expired'

/**
 * What to do when a checkout comes back for an order that already exists.
 * - `return`: hand back the same order and start nothing. It is paid, or its prompt is still on the
 *   shopper's phone, or another request for it is still being set up.
 * - `reprompt`: the last prompt failed, was cancelled or expired; send a new one for the same order.
 * - `closed`: the order was cancelled or refunded; the shopper has to start a new checkout.
 */
export function retryAction(orderStatus: string, payment: PaymentState | null): 'return' | 'reprompt' | 'closed' {
    if (orderStatus !== 'pending') return orderStatus === 'paid' || payment === 'success' ? 'return' : 'closed'
    if (payment === null || payment === 'pending' || payment === 'success') return 'return'
    return 'reprompt'
}

/** Is a request with this key and fingerprint a true retry of the stored order? */
export function sameCheckout(
    stored: { payer?: unknown; fingerprint?: unknown } | null | undefined,
    payer: string,
    fingerprint: string,
): 'same' | 'not-yours' | 'changed' {
    if (!stored || stored.payer !== payer) return 'not-yours'
    return stored.fingerprint === fingerprint ? 'same' : 'changed'
}
