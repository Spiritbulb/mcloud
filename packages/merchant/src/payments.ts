// Pure payment rules shared by the web and storefront payment routes. The routes do the
// I/O; the decisions about WHAT may be charged and WHEN an order counts as paid live here
// so they are tested once and cannot drift between the two apps.

/** The one KES→USD rate: PayPal prices KES orders with it, M-Pesa charges USD orders with it. */
export const KES_TO_USD = 0.0077

/**
 * An order's amount in shillings. Orders are recorded in their store's currency; only KES and USD
 * are offered, so any other currency is null and must not be charged.
 */
export function toKes(amount: number, currency: string | null | undefined): number | null {
    switch ((currency ?? '').toUpperCase()) {
        case 'KES': return Number(amount)
        case 'USD': return Number(amount) / KES_TO_USD
        default: return null
    }
}

/** An order can take a payment only while it is pending and not already completed. */
export function orderIsPayable(order: { status: string | null; metadata: unknown }): boolean {
    if (order.status !== 'pending') return false
    const meta = isRecord(order.metadata) ? order.metadata : {}
    return meta.payment_status !== 'completed'
}

/** A second prompt for the same order inside this window is refused (no spamming a phone). */
export const STK_REPUSH_WINDOW_MS = 60_000
/** A prompt being sent right now holds the order this long, so a double tap can't send two. */
export const STK_CLAIM_HOLD_MS = 30_000

/**
 * Why a new M-PESA prompt for this order must wait, or null when one may be sent. Reads the order
 * metadata the STK push route keeps: the last prompt sent (Daraja or PalPluss) and the claim taken
 * by a request that is sending one now (SPI-10).
 */
export function stkPushWait(metadata: unknown, now: number = Date.now()): 'sent' | 'sending' | null {
    const meta = isRecord(metadata) ? metadata : {}
    // Each time on its own: Math.max with a missing one is NaN, which let every prompt through.
    const pushes = [meta.daraja_pushed_at, meta.palpluss_pushed_at].map((t) => Date.parse(String(t ?? ''))).filter(Number.isFinite)
    if (pushes.some((t) => now - t < STK_REPUSH_WINDOW_MS)) return 'sent'
    const claimedAt = Date.parse(String(meta.stk_claimed_at ?? ''))
    if (Number.isFinite(claimedAt) && now - claimedAt < STK_CLAIM_HOLD_MS) return 'sending'
    return null
}

/**
 * Daraja only accepts whole shillings; the amount we ask for is the order total in KES, rounded up.
 * Null when the order's currency can't be charged in shillings.
 */
export function mpesaAmountDue(total: number, currency: string | null | undefined): number | null {
    const kes = toKes(total, currency)
    return kes === null || !Number.isFinite(kes) ? null : Math.ceil(Math.round(kes * 100) / 100)
}

/** True when what Safaricom reports as paid covers the order (no underpayment). */
export function mpesaPaymentCovers(paid: unknown, total: number, currency: string | null | undefined): boolean {
    const n = Number(paid)
    const due = mpesaAmountDue(total, currency)
    return due !== null && Number.isFinite(n) && n >= due
}

export type StkOutcome = 'paid' | 'failed' | 'pending'

/**
 * Read Safaricom's STK Query response for one CheckoutRequestID. The Daraja callback is
 * unsigned, so it is only a hint; this answer (fetched with the merchant's own credentials)
 * is what decides whether an order is paid. Anything unclear is `pending`, never `paid`:
 * an in-progress transaction comes back as an error body without a ResultCode.
 */
export function stkQueryOutcome(data: unknown, expectedCheckoutRequestId: string): StkOutcome {
    if (!isRecord(data)) return 'pending'
    if (String(data.ResponseCode) !== '0') return 'pending'
    if (data.CheckoutRequestID !== undefined && data.CheckoutRequestID !== expectedCheckoutRequestId) return 'pending'
    if (data.ResultCode === undefined || data.ResultCode === null || data.ResultCode === '') return 'pending'
    return String(data.ResultCode) === '0' ? 'paid' : 'failed'
}

/**
 * Normalise a Kenyan mobile number to 2547XXXXXXXX / 2541XXXXXXXX, or null when it is
 * not one. Accepts 07…, 01…, +254…, 254….
 */
export function normalizeKenyanPhone(raw: unknown): string | null {
    if (typeof raw !== 'string') return null
    const digits = raw.replace(/[\s()-]/g, '').replace(/^\+/, '')
    const full = /^0[17]\d{8}$/.test(digits) ? `254${digits.slice(1)}` : digits
    return /^254[17]\d{8}$/.test(full) ? full : null
}

export interface PayableLine {
    title: string
    price: number
    quantity: number
}

export interface PaypalAmounts {
    /** Per line, USD cents per unit (rounded the way PayPal items are). */
    lines: { title: string; unitCents: number; quantity: number }[]
    itemCents: number
    shippingCents: number
    totalCents: number
}

/** USD cents for an amount in the order's currency (KES converted, USD as is). */
function usdCentsOf(amount: number, currency: string | null | undefined): number {
    const n = Number(amount)
    return (currency ?? '').toUpperCase() === 'USD' ? Math.round(n * 100) : Math.round(n * 100 * KES_TO_USD)
}

/**
 * Price a PayPal order from the stored order lines, never from client input. PayPal is charged in
 * USD: a USD order as is, anything else as KES converted at KES_TO_USD.
 */
export function paypalAmounts(lines: PayableLine[], shipping: number, currency: string | null | undefined): PaypalAmounts {
    const usdCents = (n: number) => usdCentsOf(n, currency)
    const priced = lines.map((l) => ({
        title: l.title,
        unitCents: usdCents(l.price),
        quantity: Math.max(1, Math.floor(Number(l.quantity) || 1)),
    }))
    const itemCents = priced.reduce((s, l) => s + l.unitCents * l.quantity, 0)
    const shippingCents = usdCents(shipping || 0)
    return { lines: priced, itemCents, shippingCents, totalCents: itemCents + shippingCents }
}

export const centsToUsd = (cents: number) => (cents / 100).toFixed(2)

/** True when the amount PayPal captured (decimal string) equals what we priced. */
export function paypalCaptureMatches(captured: unknown, expectedCents: number): boolean {
    const n = Number(captured)
    return Number.isFinite(n) && Math.round(n * 100) === expectedCents
}

function isRecord(v: unknown): v is Record<string, unknown> {
    return typeof v === 'object' && v !== null && !Array.isArray(v)
}
