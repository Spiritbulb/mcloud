// apps/web/lib/server-charge-logic.ts
// How much one billing run charges a running server. Pure. Servers are billed by the minute at their
// hourly rate, from the end of the last window they were charged for (server_billing.last_billed_at).

export type BillingRow = {
  server_id: string
  org_id: string
  hourly_rate_cents: number
  last_billed_at: string
}

/** A window shorter than a minute waits for the next run. */
export const MIN_WINDOW_HOURS = 1 / 60

/** The charge for the hours since the last window, or null when there is nothing to charge yet. */
export function windowCharge(row: BillingRow, now: number): { chargeCents: number; elapsedHours: number } | null {
  const since = Date.parse(row.last_billed_at)
  if (!Number.isFinite(since)) return null
  const elapsedHours = (now - since) / 3_600_000
  if (elapsedHours < MIN_WINDOW_HOURS) return null
  const chargeCents = Math.round(row.hourly_rate_cents * elapsedHours)
  if (chargeCents <= 0) return null
  return { chargeCents, elapsedHours }
}
