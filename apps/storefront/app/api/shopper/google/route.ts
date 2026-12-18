// @route-kind: public — starts shopper Google sign-in; return URL validated against active store domains
// app/api/shopper/google/route.ts
//
// Google always returns to the platform host's callback, so sign-in starts there too (the state
// nonce cookie must be on the host that receives the callback). A custom-domain return URL is kept
// only for an active store on that domain; the callback then hands the session over by ticket.

import { randomBytes } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { googleAuthorizationUrl, shopperStateSecret } from '@mcloud/auth/shopper'
import { SHOPPER_STATE_COOKIE, shopperCookieOptions, signState } from '@mcloud/auth/shopper-logic'
import { createClient } from '@mcloud/db/server'
import { isStaging } from '@mcloud/merchant/deploy-env'
import { isPlatformHost, platformOrigin } from '@/lib/host'
import { decideReturn, parseReturn } from '@/lib/shopper-return-logic'

const headers = { 'Cache-Control': 'no-store' }
const TEN_MINUTES = 10 * 60

async function activeStoreSlugOnDomain(host: string): Promise<string | null> {
    const admin = await createClient()
    const { data } = await admin
        .from('stores')
        .select('slug')
        .eq('custom_domain', host)
        .eq('is_active', true)
        .limit(1)
        .maybeSingle()
    return data?.slug ?? null
}

export async function GET(req: NextRequest) {
    const host = req.headers.get('host') ?? ''
    const origin = platformOrigin()
    if (!isPlatformHost(host)) {
        return NextResponse.redirect(`${origin}${req.nextUrl.pathname}${req.nextUrl.search}`, { status: 307, headers })
    }

    const url = parseReturn(req.nextUrl.searchParams.get('return'))
    const domainSlug = url && url.origin !== origin ? await activeStoreSlugOnDomain(url.host) : null
    const decided = decideReturn(url, {
        platformOrigin: origin,
        domainSlug,
        allowCustomDomains: !isStaging(process.env.NEXT_PUBLIC_DEPLOY_ENV),
    })

    let authorizationUrl: string
    const nonce = randomBytes(16).toString('base64url')
    try {
        const state = signState({ returnTo: decided.url, nonce, exp: Date.now() + TEN_MINUTES * 1000 }, shopperStateSecret())
        authorizationUrl = googleAuthorizationUrl({ redirectUri: `${origin}/api/shopper/callback`, state })
    } catch (e) {
        // ShopperAuthNotConfigured, or WorkOS refusing to build the URL: send them back where they were.
        console.error('shopper google sign-in unavailable', e)
        return NextResponse.redirect(decided.url, { status: 303, headers })
    }

    const res = NextResponse.redirect(authorizationUrl, { status: 303, headers })
    res.cookies.set(SHOPPER_STATE_COOKIE, nonce, { ...shopperCookieOptions(host), maxAge: TEN_MINUTES })
    return res
}
