// @route-kind: public — OAuth callback; state is signed and bound to a nonce cookie
// app/api/shopper/callback/route.ts
//
// Google (via WorkOS) returns here, on the platform host only. A platform-host return gets the
// WorkOS session cookie directly. A custom-domain return gets a 60-second single-use ticket, redeemed
// on that host, in the browser that started sign-in there (the state's `bind`), by
// /api/shopper/ticket for a session good only in that domain's store: the merchant
// controls the domain, so the WorkOS session is never handed to it. Staging never hands off.

import { NextRequest, NextResponse } from 'next/server'
import { exchangeGoogleCode, setShopperCookie, shopperStateSecret } from '@mcloud/auth/shopper'
import { SHOPPER_STATE_COOKIE, readState, shopperCookieOptions } from '@mcloud/auth/shopper-logic'
import { isStaging } from '@mcloud/merchant/deploy-env'
import { getActiveStoreOnDomain } from '@/lib/customer-auth'
import { platformOrigin } from '@/lib/host'
import { issuesGlobalSession } from '@/lib/shopper-scope-logic'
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
    // The WorkOS session is set on this host below, so it must be exactly the platform host.
    if (!issuesGlobalSession(host, origin)) return NextResponse.redirect(home, { status: 303, headers })

    const stateParam = req.nextUrl.searchParams.get('state') ?? ''
    const code = req.nextUrl.searchParams.get('code') ?? ''
    const nonce = req.cookies.get(SHOPPER_STATE_COOKIE)?.value

    let state: { returnTo: string; nonce: string; bind?: string } | null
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

        const target = isStaging(process.env.NEXT_PUBLIC_DEPLOY_ENV) ? null : handoffHost(returnTo, origin)
        if (!target) {
            const res = redirect(returnTo, host)
            setShopperCookie(res, result.sealedSession, host)
            return res
        }
        // /google keeps a custom-domain return only with a bind, so this is belt and braces.
        if (!state.bind) return redirect(home, host)
        const store = await getActiveStoreOnDomain(target)
        if (!store) return redirect(returnTo, host)
        const ticket = await createTicket(
            { userId: result.userId, email: result.email, storeId: store.id },
            returnTo,
            origin,
            state.bind,
        )
        return redirect(`https://${target}/api/shopper/ticket?t=${encodeURIComponent(ticket)}`, host)
    } catch (e) {
        console.error('shopper google callback failed', e)
        return redirect(returnTo, host)
    }
}
