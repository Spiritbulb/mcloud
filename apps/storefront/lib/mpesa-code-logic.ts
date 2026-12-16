// Whether a shopper may attach a manual M-Pesa code to an order. Only a payable order takes one,
// a few corrections are allowed for typos, and a push goes to managers only when the order has no
// current code (the first one, or a resend after the store owner rejected the last).
import { orderIsPayable } from '@mcloud/merchant/payments'

export const MAX_MPESA_CODE_SUBMISSIONS = 3

export type MpesaCodeSubmission =
    | { ok: true; notify: boolean; count: number }
    | { ok: false; reason: 'not_payable' | 'too_many' }

export function mpesaCodeSubmission(order: { status: string | null; metadata: unknown }): MpesaCodeSubmission {
    if (!orderIsPayable(order)) return { ok: false, reason: 'not_payable' }
    const meta = order.metadata && typeof order.metadata === 'object' ? (order.metadata as Record<string, unknown>) : {}
    const prior = Number(meta.mpesa_code_submissions) || (meta.mpesa_transaction_code ? 1 : 0)
    if (prior >= MAX_MPESA_CODE_SUBMISSIONS) return { ok: false, reason: 'too_many' }
    return { ok: true, notify: !meta.mpesa_transaction_code, count: prior + 1 }
}

/** The store owner already said this code is wrong: don't let it use up another submission. */
export function isRejectedCode(meta: unknown, code: string): boolean {
    const m = meta && typeof meta === 'object' && !Array.isArray(meta) ? (meta as Record<string, unknown>) : {}
    const rejected = Array.isArray(m.mpesa_rejected_codes) ? m.mpesa_rejected_codes : []
    const want = code.trim().toUpperCase()
    return rejected.some((c) => typeof c === 'string' && c.toUpperCase() === want)
}
