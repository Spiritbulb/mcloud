// Store-owner payment steps on a pending order. Pure, no I/O: order-actions.ts loads the order,
// applies these, and writes the result scoped to the store.
//
// A paid order from here is the merchant's word, not a provider's, so it is recorded as such
// (paid_confirmed_by: 'merchant') and can always be told apart from an STK or PayPal settlement.

export type Meta = Record<string, unknown>

const asMeta = (meta: unknown): Meta => (meta && typeof meta === 'object' && !Array.isArray(meta) ? (meta as Meta) : {})

/** Metadata for an order the store owner marks paid, keeping every other key. */
export function confirmPaymentPatch(meta: Meta, userId: string, nowIso: string): Meta {
    const code = typeof meta.mpesa_transaction_code === 'string' ? meta.mpesa_transaction_code : null
    return {
        ...meta,
        payment_status: 'completed',
        paid_confirmed_by: 'merchant',
        paid_confirmed_by_user: userId,
        paid_confirmed_at: nowIso,
        ...(code ? { paid_confirmed_code: code } : {}),
    }
}

/** Metadata after the store owner says the shopper's code is wrong, or null when there is no code. */
export function rejectCodePatch(meta: Meta): Meta | null {
    const code = meta.mpesa_transaction_code
    if (typeof code !== 'string' || !code) return null
    const rest = { ...meta }
    delete rest.mpesa_transaction_code
    const prior = Array.isArray(meta.mpesa_rejected_codes)
        ? meta.mpesa_rejected_codes.filter((c): c is string => typeof c === 'string')
        : []
    return { ...rest, payment_status: 'code_rejected', mpesa_rejected_codes: [...prior, code] }
}

/** True when the change marks an unpaid order delivered: ask whether the customer paid on delivery. */
export function needsPaymentPrompt(order: { status: string }, change: { field: string; value: string }): boolean {
    return (
        order.status === 'pending' &&
        change.field === 'fulfillment_status' &&
        (change.value === 'fulfilled' || change.value === 'partially_fulfilled')
    )
}

/** The store owner rejected the shopper's last code. */
export function codeRejected(meta: unknown): boolean {
    return asMeta(meta).payment_status === 'code_rejected'
}
