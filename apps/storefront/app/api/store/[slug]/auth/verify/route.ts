// @route-kind: public — shopper sign-in: checks a code with WorkOS, rate-limited
// app/api/store/[slug]/auth/verify/route.ts
//
// Exchanges the emailed code for a shopper session and sets the host-only cookie. On the platform host
// that is the WorkOS sealed session; on a custom domain, a session scoped to that domain's store
// (lib/shopper-scope-logic.ts), since the merchant controls the domain.

import { NextRequest, NextResponse } from 'next/server'
import { ShopperAuthNotConfigured, scopedSessionToken, setShopperCookie, verifyShopperCode } from '@mcloud/auth/shopper'
import { normalizeShopperEmail } from '@mcloud/auth/shopper-logic'
import { getActiveStoreId, getActiveStoreOnDomain } from '@/lib/customer-auth'
import { platformOrigin } from '@/lib/host'
import { issuesGlobalSession, sessionScopeFor } from '@/lib/shopper-scope-logic'
import { isJsonRequest } from '@/lib/signup-logic'
import { recordShopperVerifyMiss, shopperVerifyBlocked } from '../../../_route-ratelimit'

const headers = { 'Cache-Control': 'no-store' }

export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    // JSON only: a cross-site form post (text/plain, urlencoded) is how login CSRF gets in.
    if (!isJsonRequest(req.headers.get('content-type'))) {
        return NextResponse.json({ error: 'Send JSON' }, { status: 415, headers })
    }
    const { slug } = await params
    if (!(await getActiveStoreId(slug))) {
        return NextResponse.json({ error: 'Store not found' }, { status: 404, headers })
    }
    const host = req.headers.get('host') ?? ''
    const isPlatform = issuesGlobalSession(host, platformOrigin())
    const scope = sessionScopeFor({
        isPlatform,
        domainStore: isPlatform ? null : await getActiveStoreOnDomain(host),
        slug,
    })
    if (!scope) return NextResponse.json({ error: 'Store not found' }, { status: 404, headers })

    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || 'unknown'
    if (shopperVerifyBlocked(ip)) {
        return NextResponse.json({ error: 'Too many attempts. Try again later.' }, { status: 429, headers })
    }

    const wrong = () => {
        recordShopperVerifyMiss(ip)
        return NextResponse.json({ error: 'That code is wrong or has expired.' }, { status: 400, headers })
    }

    const body = await req.json().catch(() => null)
    const email = normalizeShopperEmail(body?.email)
    const code = typeof body?.code === 'string' ? body.code.trim() : ''
    if (!email || !/^\d{6}$/.test(code)) return wrong()

    try {
        const result = await verifyShopperCode(email, code)
        if (!result) return wrong()
        const res = NextResponse.json({ email }, { status: 200, headers })
        const cookie = scope.storeId === null
            ? result.sealedSession
            : scopedSessionToken({ userId: result.userId, email: result.email, storeId: scope.storeId })
        setShopperCookie(res, cookie, host)
        return res
    } catch (e) {
        if (e instanceof ShopperAuthNotConfigured) {
            return NextResponse.json({ error: 'Sign-in is not available right now.' }, { status: 503, headers })
        }
        console.error('shopper code verify failed', e)
        return wrong()
    }
}
