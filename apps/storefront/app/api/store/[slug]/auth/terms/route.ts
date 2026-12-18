// @route-kind: public — records the caller's own consent from their shopper cookie
// app/api/store/[slug]/auth/terms/route.ts
//
// The one-time Reach consent step: the shopper accepts Spiritbulb's terms and lets Reach create and
// manage their account across the marketplace. Identity comes from the session only; the body
// must say `accepted: true`. Idempotent. Until this has run, getStoreCustomer() treats the shopper as
// signed out.

import { NextRequest, NextResponse } from 'next/server'
import { ShopperAuthNotConfigured, getShopperSession } from '@mcloud/auth/shopper'
import { getActiveStoreId } from '@/lib/customer-auth'
import { recordShopperTerms } from '@/lib/shopper-terms'
import { isJsonRequest } from '@/lib/signup-logic'

const headers = { 'Cache-Control': 'no-store' }

export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    // JSON only: a cross-site form post (text/plain, urlencoded) could otherwise accept on a shopper's behalf.
    if (!isJsonRequest(req.headers.get('content-type'))) {
        return NextResponse.json({ error: 'Send JSON' }, { status: 415, headers })
    }
    const { slug } = await params
    const storeId = await getActiveStoreId(slug)
    if (!storeId) return NextResponse.json({ error: 'Store not found' }, { status: 404, headers })

    const body = await req.json().catch(() => null)
    if (body?.accepted !== true) {
        return NextResponse.json({ error: 'Tick the box to continue.' }, { status: 400, headers })
    }

    try {
        const session = await getShopperSession()
        // A custom-domain session is good only for the store it was made for.
        if (!session || (session.storeId !== null && session.storeId !== storeId)) {
            return NextResponse.json({ error: 'Not signed in' }, { status: 401, headers })
        }
        if (!(await recordShopperTerms(session, storeId))) {
            return NextResponse.json({ error: 'Could not save. Try again.' }, { status: 500, headers })
        }
        return new NextResponse(null, { status: 204, headers })
    } catch (e) {
        if (e instanceof ShopperAuthNotConfigured) {
            return NextResponse.json({ error: 'Sign-in is not available right now.' }, { status: 503, headers })
        }
        throw e
    }
}
