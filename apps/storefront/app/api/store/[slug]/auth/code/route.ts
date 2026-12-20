// @route-kind: public — shopper sign-in: sends a code to the address given, rate-limited
// app/api/store/[slug]/auth/code/route.ts
//
// Emails a 6-digit sign-in code. Always answers 204 for a valid address, even when WorkOS
// refuses, so the route reveals nothing about which accounts exist.

import { NextRequest, NextResponse } from 'next/server'
import { ShopperAuthNotConfigured, sendShopperCode } from '@mcloud/auth/shopper'
import { normalizeShopperEmail } from '@mcloud/auth/shopper-logic'
import { getActiveStoreId } from '@/lib/customer-auth'
import { isJsonRequest } from '@/lib/signup-logic'
import { allowShopperCode } from '../../../_route-ratelimit'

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

    const body = await req.json().catch(() => null)
    const email = normalizeShopperEmail(body?.email)
    if (!email) {
        return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400, headers })
    }

    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || 'unknown'
    if (!allowShopperCode(ip, email)) {
        return NextResponse.json({ error: 'Too many codes requested. Try again later.' }, { status: 429, headers })
    }

    try {
        await sendShopperCode(email)
    } catch (e) {
        if (e instanceof ShopperAuthNotConfigured) {
            return NextResponse.json({ error: 'Sign-in is not available right now.' }, { status: 503, headers })
        }
        console.error('shopper code send failed', e)
    }
    return new NextResponse(null, { status: 204, headers })
}
