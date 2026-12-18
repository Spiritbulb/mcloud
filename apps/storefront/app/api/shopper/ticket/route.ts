// @route-kind: public — redeems a single-use 60 s handoff ticket for this host
// app/api/shopper/ticket/route.ts
//
// The last hop of a Google sign-in that started on a custom domain: swaps the ticket the platform
// callback made for a shopper cookie on this host that is good only for this domain's store. A ticket works once, for 60 seconds, only on
// the host its return URL names and only when this deployment's platform origin made it.

import { NextRequest, NextResponse } from 'next/server'
import { scopedSessionToken, setShopperCookie } from '@mcloud/auth/shopper'
import { platformOrigin } from '@/lib/host'
import { redeemTicket } from '@/lib/shopper-ticket'

const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }

export async function GET(req: NextRequest) {
    const host = req.headers.get('host') ?? ''
    const token = req.nextUrl.searchParams.get('t') ?? ''

    let redeemed: Awaited<ReturnType<typeof redeemTicket>> = null
    try {
        redeemed = await redeemTicket(token, platformOrigin(), host)
    } catch (e) {
        console.error('shopper ticket redeem failed', e)
    }
    if (!redeemed) return NextResponse.redirect(new URL('/', req.url), { status: 303, headers })

    const { userId, email, storeId, returnUrl } = redeemed
    let cookie: string
    try {
        cookie = scopedSessionToken({ userId, email, storeId })
    } catch (e) {
        console.error('shopper ticket session unavailable', e) // ShopperAuthNotConfigured
        return NextResponse.redirect(new URL('/', req.url), { status: 303, headers })
    }
    const res = NextResponse.redirect(returnUrl, { status: 303, headers })
    setShopperCookie(res, cookie, host)
    return res
}
