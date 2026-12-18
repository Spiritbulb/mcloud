// Pure rules for the admin Orders page's Cancel and Delete. The actions live in
// app/admin/orders/actions.ts and check these again server-side before writing.

export type AdminOrderFacts = { status: string | null; metadata: unknown }

const meta = (o: AdminOrderFacts): Record<string, unknown> =>
    o.metadata && typeof o.metadata === 'object' && !Array.isArray(o.metadata) ? (o.metadata as Record<string, unknown>) : {}

/** Any order not already closed out by a cancel or refund. Cancelling never refunds anything. */
export function canCancel(o: AdminOrderFacts): boolean {
    return o.status !== 'cancelled' && o.status !== 'refunded'
}

// Any of these means money moved or a shopper claimed to have paid: such an order stays on the books.
const PAYMENT_TRACES = ['mpesa_transaction_code', 'mpesa_rejected_codes', 'mpesa_amount_paid', 'paypal_captured_amount']
const PAID_STATES = new Set(['paid', 'underpaid', 'completed'])

/** Only unpaid or cancelled orders that never saw a payment or a payment code (test and spam orders). */
export function canDelete(o: AdminOrderFacts): boolean {
    if (o.status !== 'pending' && o.status !== 'cancelled') return false
    const m = meta(o)
    // Ever paid, by a provider or the store owner's word, or cancelled from paid or refunded: keep it.
    if (m.paid_confirmed_by != null || m.cancelled_from === 'paid' || m.cancelled_from === 'refunded') return false
    if (PAYMENT_TRACES.some((k) => m[k] != null && m[k] !== '')) return false
    return !PAID_STATES.has(String(m.payment_status ?? ''))
}

/** The admin's reason for a cancel: trimmed, 3 to 200 characters, else null. */
export function cancelReason(raw: unknown): string | null {
    if (typeof raw !== 'string') return null
    const r = raw.trim()
    return r.length >= 3 && r.length <= 200 ? r : null
}

/** Money came in (paid, or any amount recorded): the cancel dialog warns that cancelling doesn't refund. */
export function moneyRecorded(o: AdminOrderFacts): boolean {
    if (o.status === 'paid') return true
    const m = meta(o)
    return m.mpesa_amount_paid != null || m.paypal_captured_amount != null || PAID_STATES.has(String(m.payment_status ?? ''))
}
