// apps/storefront/app/api/store/_route-ratelimit.ts
// Best-effort in-memory limits for two storefront routes. PER serverless instance, like
// _analytics-ratelimit.ts: they blunt one abusive source on a warm instance, not a global limit.
//
// Order lookups (GET /api/store/[slug]/orders/[orderNumber]) count only MISSES per IP. Guessing
// order numbers produces misses; real shoppers open orders that exist. Many Kenyan mobile users
// share one carrier IP, so capping every lookup per IP would block real buyers.
//
// Shopper sign-in codes count every send, per email and per IP, so the route cannot be used to mail
// strangers. Code checks count only wrong codes per IP, like order lookups.
//
// Guest checkout (POST /api/store/[slug]/checkout without a session) counts only NEW guest orders
// per IP: a retry that hands back the same order does not count, and signed-in shoppers are never
// limited. Unpaid orders hold stock for 24 hours, so this stops one source tying up a shop's stock
// with throwaway guest orders. The cap is generous because many buyers share a carrier IP.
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
const CODE_WINDOW_MS = 15 * MINUTE
const CODE_MAX_PER_EMAIL = 5
const CODE_MAX_PER_IP = 20
const VERIFY_MISS_WINDOW_MS = 15 * MINUTE
const VERIFY_MISS_MAX = 30
const GUEST_ORDER_WINDOW_MS = 60 * MINUTE
const GUEST_ORDER_MAX = 20

const SWEEP_AT = 5000
/** Hard cap per instance: a flood of distinct keys evicts the oldest buckets rather than growing memory. */
const MAX_BUCKETS = 20000

function sweep(now: number) {
  if (buckets.size < SWEEP_AT) return
  for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k)
  // Maps iterate in insertion order, so this drops the oldest windows first.
  for (const k of buckets.keys()) {
    if (buckets.size < MAX_BUCKETS) break
    buckets.delete(k)
  }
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

/** True if a sign-in code may be sent: every send counts, max 5 per email and 20 per IP / 15 min. */
export function allowShopperCode(ip: string, email: string): boolean {
  const now = Date.now()
  const perEmail = add(`shopper-code-email:${email}`, CODE_WINDOW_MS, now)
  const perIp = add(`shopper-code-ip:${ip}`, CODE_WINDOW_MS, now)
  return perEmail <= CODE_MAX_PER_EMAIL && perIp <= CODE_MAX_PER_IP
}

/** True once this IP has entered 30 wrong sign-in codes in 15 minutes. Check before the code is tried. */
export function shopperVerifyBlocked(ip: string): boolean {
  return (current(`shopper-verify-miss:${ip}`, Date.now())?.count ?? 0) >= VERIFY_MISS_MAX
}

/** Count a wrong or expired sign-in code. */
export function recordShopperVerifyMiss(ip: string): void {
  add(`shopper-verify-miss:${ip}`, VERIFY_MISS_WINDOW_MS, Date.now())
}

/** True once this IP has placed 20 new guest orders in an hour. Check before the order is created. */
export function guestOrderBlocked(ip: string): boolean {
  return (current(`guest-order:${ip}`, Date.now())?.count ?? 0) >= GUEST_ORDER_MAX
}

/** Count a guest order that was newly created (not a retry handed the same order back). */
export function recordGuestOrder(ip: string): void {
  add(`guest-order:${ip}`, GUEST_ORDER_WINDOW_MS, Date.now())
}
