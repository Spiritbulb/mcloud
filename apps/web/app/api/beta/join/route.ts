// @route-kind: public — public beta signup, rate-limited per email/IP, called cross-origin
// POST /api/beta/join  { email, source? }
// Public, cross-origin beta signup (e.g. from spiritbulb.org/nuru) that returns the Play opt-in
// URL. Same logic and rate limit as the /beta page's server action (lib/beta-signup.ts). CORS
// reflection is added by proxy.ts for all /api/* routes.
import { NextResponse, type NextRequest } from 'next/server'
import { clientIp, signUpForBeta } from '@/lib/beta-signup'

// One shared closed-testing group covers every mcloud beta app; the opt-in URL
// is per-app. Nuru's Play testing link:
const NURU_OPT_IN_URL = 'https://play.google.com/apps/testing/co.ke.mcloud.nuru'

export async function POST(req: NextRequest) {
    let body: { email?: unknown; source?: unknown }
    try {
        body = await req.json()
    } catch {
        return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
    }

    const result = await signUpForBeta({ email: body.email, source: body.source, ip: clientIp(req.headers) })
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })
    return NextResponse.json({ ok: true, optInUrl: NURU_OPT_IN_URL }, { headers: { 'Cache-Control': 'no-store' } })
}
