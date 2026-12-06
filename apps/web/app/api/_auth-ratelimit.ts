// apps/web/app/api/_auth-ratelimit.ts
// Best-effort in-memory rate limiter for the UNAUTHENTICATED magic-code endpoints
// (web + mobile). PER serverless instance — on Vercel requests fan out, so this
// blunts rapid repeats on a warm instance rather than enforcing a global limit;
// WorkOS Magic Auth's own limits are the real backstop. Swap to Upstash/Supabase
// (keyed the same way) if distributed abuse appears.
//
// Keys count against BOTH email and IP, so neither a single inbox nor a single
// source can exceed the cap. Send and verify have separate caps.

const WINDOW_MS = 15 * 60 * 1000 // 15 minutes
const SEND_MAX = 3
const VERIFY_MAX = 5

type Bucket = { count: number; resetAt: number }
const buckets = new Map<string, Bucket>()

function hit(key: string, max: number, now: number): boolean {
  const b = buckets.get(key)
  if (!b || b.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + WINDOW_MS })
    return true
  }
  if (b.count >= max) return false
  b.count += 1
  return true
}

// Opportunistic cleanup so the map can't grow unbounded on a long-lived instance.
function sweep(now: number) {
  if (buckets.size < 5000) return
  for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k)
}

function allow(prefix: string, email: string, ip: string, max: number): boolean {
  const now = Date.now()
  sweep(now)
  // Evaluate both so both counters advance; allowed only if both are under cap.
  const emailOk = hit(`${prefix}:email:${email.toLowerCase()}`, max, now)
  const ipOk = hit(`${prefix}:ip:${ip}`, max, now)
  return emailOk && ipOk
}

/** True if a magic-code SEND is allowed (max 3 / 15 min per email and per ip). */
export function allowMagicSend(email: string, ip: string): boolean {
  return allow('send', email, ip, SEND_MAX)
}

const BETA_MAX = 3

/**
 * True if a beta-list signup is allowed (max 3 / 15 min per email and per ip). Its own bucket,
 * so joining the beta never uses up someone's login-code sends.
 */
export function allowBetaSignup(email: string, ip: string): boolean {
  return allow('beta', email, ip, BETA_MAX)
}

/** True if a magic-code VERIFY attempt is allowed (max 5 / 15 min per email and per ip). */
export function allowMagicVerify(email: string, ip: string): boolean {
  return allow('verify', email, ip, VERIFY_MAX)
}

const HANDOFF_MAX = 10

/**
 * True if an SSO handoff mint is allowed (max 10 / 15 min per key and per ip).
 * `key` is the authenticated user id (the mint is already authenticated, so this
 * just bounds a hot path); `allow` treats its second arg as an opaque key.
 */
export function allowHandoffMint(key: string, ip: string): boolean {
  return allow('handoff', key, ip, HANDOFF_MAX)
}

const HANDOFF_REDEEM_MAX = 10

/**
 * True if a PKCE handoff redeem is allowed (max 10 / 15 min per ip). The caller is unauthenticated
 * and the ticket id is the only other thing it presents, so only the ip is counted.
 */
export function allowHandoffRedeem(ip: string): boolean {
  return hit(`handoff-redeem:ip:${ip}`, HANDOFF_REDEEM_MAX, Date.now())
}

const KEY_CHECK_MAX = 10

/**
 * True if a store-key check is allowed (max 10 / 15 min per signed-in user). Counted per user and
 * not per IP: mobile carriers put many people behind one address. Keys are about 59 bits, so this
 * is a second line of defence against guessing, not the first.
 */
export function allowStoreKeyCheck(userId: string): boolean {
  const now = Date.now()
  sweep(now)
  return hit(`storekey:user:${userId}`, KEY_CHECK_MAX, now)
}
