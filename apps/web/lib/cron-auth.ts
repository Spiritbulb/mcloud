// apps/web/lib/cron-auth.ts
// The bearer check every cron route uses: constant-time, and closed when the secret is not set.
import { timingSafeEqual } from 'node:crypto'

export function bearerMatches(header: string | null, secret: string | undefined): boolean {
  if (!secret) return false
  const got = Buffer.from(header ?? '')
  const want = Buffer.from(`Bearer ${secret}`)
  return got.length === want.length && timingSafeEqual(got, want)
}
