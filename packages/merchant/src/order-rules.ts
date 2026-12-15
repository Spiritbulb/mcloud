// Shared rules for which orders a merchant is told to act on. Pure, no I/O.
// They mirror `apps/web/lib/palpluss-store-payments.ts` (payment states); callers pass
// the flat field selected via PostgREST (`metadata->>payment_status`).

export type OrderFacts = {
  status: string
  fulfillment_status: string | null
  payment_status: string | null
  created_at: string | null
}

export const CONFIRM_MIN_AGE_MS = 3_600_000
export const CONFIRM_MAX_AGE_MS = 48 * 3_600_000

const CONFIRMABLE_PAYMENT_STATES = new Set<string | null>([null, 'pending', 'submitted', 'failed'])

export function isSale(o: Pick<OrderFacts, 'status'>): boolean {
  return o.status === 'paid'
}

export function isToFulfil(o: Pick<OrderFacts, 'status' | 'fulfillment_status'>): boolean {
  return isSale(o) && o.fulfillment_status !== 'fulfilled'
}

export function isUnderpaid(o: Pick<OrderFacts, 'status' | 'payment_status'>): boolean {
  return o.status === 'pending' && o.payment_status === 'underpaid'
}

export function isToConfirm(o: OrderFacts, now: number): boolean {
  if (o.status !== 'pending' || !CONFIRMABLE_PAYMENT_STATES.has(o.payment_status)) return false
  if (!o.created_at) return false
  const age = now - Date.parse(o.created_at)
  return age >= CONFIRM_MIN_AGE_MS && age <= CONFIRM_MAX_AGE_MS
}
