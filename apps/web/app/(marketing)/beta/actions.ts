'use server'

// Closed-beta signup from the /beta page. The logic, including the rate limit, lives in
// lib/beta-signup.ts and is shared with /api/beta/join.
import { headers } from 'next/headers'
import { clientIp, signUpForBeta } from '@/lib/beta-signup'

export type BetaSignupResult = { ok: true; optInUrl: string | null } | { ok: false; error: string }

export async function joinBeta(input: { email: string; source?: string }): Promise<BetaSignupResult> {
    const result = await signUpForBeta({ ...input, ip: clientIp(await headers()) })
    if (!result.ok) return { ok: false, error: result.error }
    return { ok: true, optInUrl: process.env.BETA_PLAY_OPT_IN_URL || null }
}
