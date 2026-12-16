// apps/storefront/app/api/store/_route-ratelimit.ts
// Best-effort in-memory limits for two storefront routes. PER serverless instance, like
// _analytics-ratelimit.ts: they blunt one abusive source on a warm instance, not a global limit.
//
// Order lookups (GET /api/store/[slug]/orders/[orderNumber]) count only MISSES per IP. Guessing
// order numbers produces misses; real shoppers open orders that exist. Many Kenyan mobile users
// share one carrier IP, so capping every lookup per IP would block real buyers.
//
// Credential tests (POST .../payments/mpesa/test-credentials) are capped per user and store, so
// a signed-in manager cannot use the route to hammer Safaricom's token endpoint.

type Bucket = { count: number; resetAt: number }
const buckets = new Map<string, Bucket>()

const MINUTE = 60 * 1000
const ORDER_MISS_WINDOW_MS = 15 * MINUTE
const ORDER_MISS_MAX = 30
const CRED_WINDOW_MS = 15 * MINUTE
const CRED_MAX = 10

function sweep(now: number) {
  if (buckets.size < 5000) return
  for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k)
}

function current(key: string, now: number): Bucket | undefined {
  const b = buckets.get(key)
  return b && b.resetAt > now ? b : undefined
}

function add(key: string, windowMs: number, now: number): number {
  sweep(now)
  const b = current(key, now)
  if (!b) {
    buckets.set(key, { count: 1, resetAt: now + windowMs })
    return 1
  }
  b.count += 1
  return b.count
}

/** True once this IP has missed 30 order lookups in 15 minutes. Check before the lookup. */
export function orderLookupBlocked(ip: string): boolean {
  return (current(`order-miss:${ip}`, Date.now())?.count ?? 0) >= ORDER_MISS_MAX
}

/** Count a lookup that found no order. */
export function recordOrderLookupMiss(ip: string): void {
  add(`order-miss:${ip}`, ORDER_MISS_WINDOW_MS, Date.now())
}

/** True if a Daraja credential test is allowed (max 10 / 15 min per user and store). */
export function allowCredentialTest(userId: string, storeId: string): boolean {
  return add(`cred:${userId}:${storeId}`, CRED_WINDOW_MS, Date.now()) <= CRED_MAX
}
