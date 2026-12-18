// @route-kind: public — starts shopper Google sign-in on this host; sets a browser-binding cookie
// app/api/shopper/start/route.ts
//
// Where "Continue with Google" points, on every host. The platform host goes straight to
// /api/shopper/google. A custom domain first sets a host-only random cookie and passes its sha256 as
// `bind`; it travels in the signed state onto the handoff ticket, and /api/shopper/ticket redeems the
// ticket only in the browser holding that cookie.

import { randomBytes } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { shopperCookieOptions } from '@mcloud/auth/shopper-logic'
import { platformOrigin } from '@/lib/host'
import { issuesGlobalSession } from '@/lib/shopper-scope-logic'
import { BIND_TTL_SECONDS, SHOPPER_BIND_COOKIE, bindHash } from '@/lib/shopper-ticket-logic'

const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }

export async function GET(req: NextRequest) {
    const host = req.headers.get('host') ?? ''
    const origin = platformOrigin()
    const google = new URL('/api/shopper/google', origin)
    const returnTo = req.nextUrl.searchParams.get('return')
    if (returnTo) google.searchParams.set('return', returnTo)

    if (issuesGlobalSession(host, origin)) return NextResponse.redirect(google, { status: 303, headers })

    const bind = randomBytes(32).toString('base64url')
    google.searchParams.set('bind', bindHash(bind))
    const res = NextResponse.redirect(google, { status: 303, headers })
    res.cookies.set(SHOPPER_BIND_COOKIE, bind, { ...shopperCookieOptions(host), maxAge: BIND_TTL_SECONDS })
    return res
}
