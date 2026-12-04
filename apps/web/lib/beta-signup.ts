// Closed-beta signup, shared by the /beta page's server action and the cross-origin
// /api/beta/join route. Records the email in `beta_signups`, then adds it to the
// beta@spiritbulb.org Google Group (wired to Play Console closed testing). A group-add failure is
// non-fatal: the row keeps group_status='error' for retry. Rate-limited per email and IP.
import { createClient } from '@mcloud/db/server'
import { allowBetaSignup } from '@/app/api/_auth-ratelimit'
import { addToBetaGroup, isGoogleGroupConfigured } from './google-group'

// Pragmatic email shape check: not RFC-perfect, just enough to reject junk.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export type BetaSignup =
    | { ok: true }
    | { ok: false; status: 400 | 429 | 500; error: string }

export async function signUpForBeta(input: { email: unknown; source?: unknown; ip: string }): Promise<BetaSignup> {
    const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : ''
    if (!EMAIL_RE.test(email)) return { ok: false, status: 400, error: 'Please enter a valid email address.' }
    const source = typeof input.source === 'string' ? input.source.trim() || null : null

    if (!allowBetaSignup(email, input.ip)) {
        return { ok: false, status: 429, error: 'Too many attempts. Please wait a few minutes and try again.' }
    }

    const supabase = await createClient()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase as any).from('beta_signups').insert({ email, source })
    // 23505: already on the list, so skip the group add.
    if (error?.code === '23505') return { ok: true }
    if (error) {
        console.error('[beta signup]', error.message)
        return { ok: false, status: 500, error: 'Something went wrong. Please try again.' }
    }

    if (isGoogleGroupConfigured()) {
        const result = await addToBetaGroup(email)
        const update = result.ok
            ? { group_status: 'added', group_error: null, group_added_at: new Date().toISOString() }
            : { group_status: 'error', group_error: result.error }
        if (!result.ok) console.error('[beta group]', email, result.error)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (supabase as any).from('beta_signups').update(update).eq('email', email)
    }
    return { ok: true }
}

/** The caller's IP from forwarding headers, as the other public endpoints read it. */
export function clientIp(headers: Headers): string {
    return headers.get('x-forwarded-for')?.split(',')[0]?.trim() || headers.get('x-real-ip') || 'unknown'
}
