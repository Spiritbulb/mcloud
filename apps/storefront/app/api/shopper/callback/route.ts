// @route-kind: public — OAuth callback; state is signed and bound to a nonce cookie
// app/api/shopper/callback/route.ts
//
// Google (via WorkOS) returns here, on the platform host only. A platform-host return gets the
// cookie directly; a custom-domain return gets a 60-second single-use ticket redeemed on that host
// by /api/shopper/ticket, so the session never travels in a URL.

import { NextRequest, NextResponse } from 'next/server'
import { exchangeGoogleCode, setShopperCookie, shopperStateSecret } from '@mcloud/auth/shopper'
import { SHOPPER_STATE_COOKIE, readState, shopperCookieOptions } from '@mcloud/auth/shopper-logic'
import { platformOrigin } from '@/lib/host'
import { createTicket } from '@/lib/shopper-ticket'

const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }

function redirect(to: string, host: string): NextResponse {
    const res = NextResponse.redirect(to, { status: 303, headers })
    res.cookies.set(SHOPPER_STATE_COOKIE, '', { ...shopperCookieOptions(host), maxAge: 0 })
    return res
}

/** The custom-domain host to hand the session to, or null when `returnTo` is on the platform host. */
function handoffHost(returnTo: string, origin: string): string | null {
    try {
        const url = new URL(returnTo)
        return url.origin === origin ? null : url.host
    } catch {
        return null
    }
}

export async function GET(req: NextRequest) {
    const host = req.headers.get('host') ?? ''
    const origin = platformOrigin()
    const home = `${origin}/`

    const stateParam = req.nextUrl.searchParams.get('state') ?? ''
    const code = req.nextUrl.searchParams.get('code') ?? ''
    const nonce = req.cookies.get(SHOPPER_STATE_COOKIE)?.value

    let state: { returnTo: string; nonce: string } | null
    try {
        state = readState(stateParam, shopperStateSecret(), Date.now())
    } catch {
        return redirect(home, host) // ShopperAuthNotConfigured
    }
    if (!state || !nonce || state.nonce !== nonce) return redirect(home, host)

    const { returnTo } = state
    if (!code) return redirect(returnTo, host)

    try {
        const result = await exchangeGoogleCode(code)
        if (!result) return redirect(returnTo, host)

        const target = handoffHost(returnTo, origin)
        if (!target) {
            const res = redirect(returnTo, host)
            setShopperCookie(res, result.sealedSession, host)
            return res
        }
        const ticket = await createTicket(result.sealedSession, returnTo, origin)
        return redirect(`https://${target}/api/shopper/ticket?t=${encodeURIComponent(ticket)}`, host)
    } catch (e) {
        console.error('shopper google callback failed', e)
        return redirect(returnTo, host)
    }
}
