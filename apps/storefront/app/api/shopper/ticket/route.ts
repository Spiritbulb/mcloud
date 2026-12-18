// @route-kind: public — redeems a single-use 60 s handoff ticket for this host
// app/api/shopper/ticket/route.ts
//
// The last hop of a Google sign-in that started on a custom domain: swaps the ticket the platform
// callback made for a shopper cookie on this host that is good only for this domain's store. A ticket works once, for 60 seconds, only on
// the host its return URL names, only when this deployment's platform origin made it, and only in the
// browser holding the bind cookie /api/shopper/start set when sign-in began.

import { NextRequest, NextResponse } from 'next/server'
import { scopedSessionToken, setShopperCookie } from '@mcloud/auth/shopper'
import { shopperCookieOptions } from '@mcloud/auth/shopper-logic'
import { platformOrigin } from '@/lib/host'
import { redeemTicket } from '@/lib/shopper-ticket'
import { SHOPPER_BIND_COOKIE } from '@/lib/shopper-ticket-logic'

const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }

/** The bind cookie is single use too: clear it whatever happens. */
function redirect(to: string | URL, host: string): NextResponse {
    const res = NextResponse.redirect(to, { status: 303, headers })
    res.cookies.set(SHOPPER_BIND_COOKIE, '', { ...shopperCookieOptions(host), maxAge: 0 })
    return res
}

export async function GET(req: NextRequest) {
    const host = req.headers.get('host') ?? ''
    const token = req.nextUrl.searchParams.get('t') ?? ''
    const bindCookie = req.cookies.get(SHOPPER_BIND_COOKIE)?.value

    let redeemed: Awaited<ReturnType<typeof redeemTicket>> = null
    try {
        redeemed = await redeemTicket(token, platformOrigin(), host, bindCookie)
    } catch (e) {
        console.error('shopper ticket redeem failed', e)
    }
    if (!redeemed) return redirect(new URL('/', req.url), host)

    const { userId, email, storeId, returnUrl } = redeemed
    let cookie: string
    try {
        cookie = scopedSessionToken({ userId, email, storeId })
    } catch (e) {
        console.error('shopper ticket session unavailable', e) // ShopperAuthNotConfigured
        return redirect(new URL('/', req.url), host)
    }
    const res = redirect(returnUrl, host)
    setShopperCookie(res, cookie, host)
    return res
}
