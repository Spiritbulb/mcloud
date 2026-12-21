// apps/web/lib/server-billing-logic.ts
// What the server page says about one server's bill: the rate it is charged and whether charging is
// on. Pure, tested in server-billing-logic.test.ts. The charging itself is lib/server-billing.ts
// (the cron route /api/cron/servers/bill, every 10 minutes), which charges server_billing rows that are not suspended.
import { centsToKes } from './wallet-math'

/** wallet-math.ts derives the hourly rate as monthly ÷ 730, so the month shown here is the same 730 hours. */
export const HOURS_PER_MONTH = 730

export type ServerBillingRow = {
  hourly_rate_cents: number
  last_billed_at: string
  suspended_at: string | null
}

export type ServerBillingSummary = {
  hourlyKes: number
  monthlyKes: number
  suspended: boolean
  /** ISO time of the last charge, or when charging was suspended. */
  since: string
  /** Hours the wallet covers at this server's rate alone; null when the rate is zero. */
  walletHours: number | null
}

export function serverBillingSummary(row: ServerBillingRow, balanceCents: number): ServerBillingSummary {
  const rate = Math.max(0, row.hourly_rate_cents)
  return {
    hourlyKes: centsToKes(rate),
    monthlyKes: centsToKes(rate * HOURS_PER_MONTH),
    suspended: row.suspended_at !== null,
    since: row.suspended_at ?? row.last_billed_at,
    walletHours: rate > 0 ? Math.floor(Math.max(0, balanceCents) / rate) : null,
  }
}

export function formatKes(kes: number): string {
  return `KSh ${kes.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

/** "about 3 days", "5 hours", "less than an hour": how long the wallet lasts. */
export function formatWalletHours(hours: number): string {
  if (hours < 1) return 'less than an hour'
  if (hours < 48) return `${hours} ${hours === 1 ? 'hour' : 'hours'}`
  const days = Math.floor(hours / 24)
  return `about ${days} days`
}

/** "just now", "12 minutes ago", "3 hours ago", "2 days ago". `now` is passed in so rendering stays pure. */
export function timeAgo(iso: string, now: number): string {
  const ms = now - Date.parse(iso)
  if (!Number.isFinite(ms)) return 'unknown'
  const minutes = Math.floor(Math.max(0, ms) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 48) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`
  return `${Math.floor(hours / 24)} days ago`
}
