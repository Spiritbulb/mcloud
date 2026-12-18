// @route-kind: public — redeems a single-use 60 s handoff ticket for this host
// app/api/shopper/ticket/route.ts
//
// The last hop of a Google sign-in that started on a custom domain: swaps the ticket the platform
// callback made for the shopper cookie on this host. A ticket works once, for 60 seconds, only on
// the host its return URL names and only when this deployment's platform origin made it.

import { NextRequest, NextResponse } from 'next/server'
import { setShopperCookie } from '@mcloud/auth/shopper'
import { platformOrigin } from '@/lib/host'
import { redeemTicket } from '@/lib/shopper-ticket'

const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }

export async function GET(req: NextRequest) {
    const host = req.headers.get('host') ?? ''
    const token = req.nextUrl.searchParams.get('t') ?? ''

    let redeemed: { sealedSession: string; returnUrl: string } | null = null
    try {
        redeemed = await redeemTicket(token, platformOrigin(), host)
    } catch (e) {
        console.error('shopper ticket redeem failed', e)
    }
    if (!redeemed) return NextResponse.redirect(new URL('/', req.url), { status: 303, headers })

    const res = NextResponse.redirect(redeemed.returnUrl, { status: 303, headers })
    setShopperCookie(res, redeemed.sealedSession, host)
    return res
}
