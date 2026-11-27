// Shared rules for which orders a merchant is told to act on. Pure, no I/O.
// They mirror `store_overview_totals` (donations) and
// `apps/web/lib/palpluss-store-payments.ts` (payment states).
// Donations are orders with metadata isDonation = 'true'; callers pass the
// flat fields selected via PostgREST (`metadata->>isDonation`, `metadata->>payment_status`).

export type OrderFacts = {
  status: string
  fulfillment_status: string | null
  is_donation: string | boolean | null
  payment_status: string | null
  created_at: string | null
}

export const CONFIRM_MIN_AGE_MS = 3_600_000
export const CONFIRM_MAX_AGE_MS = 48 * 3_600_000

const CONFIRMABLE_PAYMENT_STATES = new Set<string | null>([null, 'pending', 'submitted', 'failed'])

export function isDonation(o: Pick<OrderFacts, 'is_donation'>): boolean {
  return o.is_donation === true || o.is_donation === 'true'
}

export function isCompletedDonation(o: Pick<OrderFacts, 'is_donation' | 'payment_status'>): boolean {
  return isDonation(o) && o.payment_status === 'completed'
}

export function isSale(o: Pick<OrderFacts, 'status' | 'is_donation'>): boolean {
  return o.status === 'paid' && !isDonation(o)
}

export function isToFulfil(o: Pick<OrderFacts, 'status' | 'fulfillment_status' | 'is_donation'>): boolean {
  return isSale(o) && o.fulfillment_status !== 'fulfilled'
}

export function isUnderpaid(o: Pick<OrderFacts, 'status' | 'payment_status' | 'is_donation'>): boolean {
  return o.status === 'pending' && o.payment_status === 'underpaid' && !isDonation(o)
}

export function isToConfirm(o: OrderFacts, now: number): boolean {
  if (o.status !== 'pending' || isDonation(o) || !CONFIRMABLE_PAYMENT_STATES.has(o.payment_status)) return false
  if (!o.created_at) return false
  const age = now - Date.parse(o.created_at)
  return age >= CONFIRM_MIN_AGE_MS && age <= CONFIRM_MAX_AGE_MS
}
