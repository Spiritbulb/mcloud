// Best-effort limit on M-Pesa PIN prompts started by signed-in people (wallet top-ups, Reach
// checkout): 3 per 10 minutes per person AND per phone, so nobody can flood a number with prompts
// or drag down the PalPluss success ratio. In memory, per server instance, like the login limits
// in app/api/_auth-ratelimit.ts; move both to a shared store if abuse gets distributed.
import { normalizeKenyanPhone } from '@mcloud/merchant/payments'

const WINDOW_MS = 10 * 60_000
const MAX = 3

const hits = new Map<string, number[]>()

function count(key: string, now: number): number[] {
    const recent = (hits.get(key) ?? []).filter((t) => t > now - WINDOW_MS)
    hits.set(key, recent)
    return recent
}

export function allowStkPrompt(userId: string, phone: string, now: number = Date.now()): boolean {
    if (hits.size > 5000) for (const [k, ts] of hits) if (!ts.some((t) => t > now - WINDOW_MS)) hits.delete(k)
    const userKey = `u:${userId}`
    const phoneKey = `p:${normalizeKenyanPhone(phone) ?? phone.replace(/\D/g, '')}`
    const byUser = count(userKey, now)
    const byPhone = count(phoneKey, now)
    if (byUser.length >= MAX || byPhone.length >= MAX) return false
    byUser.push(now)
    byPhone.push(now)
    return true
}
