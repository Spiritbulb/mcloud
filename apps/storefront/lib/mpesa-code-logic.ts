// Whether a shopper may attach a manual M-Pesa code to an order. Only a payable order takes one,
// a few corrections are allowed for typos, and only the first submission pushes to managers.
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
    return { ok: true, notify: prior === 0, count: prior + 1 }
}
