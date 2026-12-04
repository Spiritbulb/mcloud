// What an admin plan revoke cancelled, in words for the audit log. Revokes do not refund
// (owner's decision, 2026-12-04); the audit entry is the record.

export type CancelledSubscription = {
    id: string
    provider: string | null
    amount: number | null
    currency: string | null
    plan: string | null
}

export function describeRevoke(before: string, cancelled: CancelledSubscription[]): string {
    const head = `Revoked paid plan (was ${before})`
    if (!cancelled.length) return `${head}; no active subscription`
    const paid = cancelled.reduce((sum, c) => sum + (Number(c.amount) || 0), 0)
    const currency = cancelled.find((c) => c.currency)?.currency ?? 'KES'
    return `${head}; cancelled ${cancelled.length} subscription(s), ${currency} ${paid.toLocaleString('en-US')} paid, not refunded`
}
