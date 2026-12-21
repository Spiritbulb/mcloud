// @route-kind: public — returns only the caller's own shopper email and terms status from their cookie
// app/api/store/[slug]/auth/me/route.ts
//
// How the browser learns who is signed in, so public store pages can stay cached. Reads the
// session only: it never creates a `customers` row. `needsTerms` is true for a signed-in identity
// that has not yet accepted the Reach shopper terms; the browser then shows the consent step.

import { NextRequest, NextResponse } from 'next/server'
import { ShopperAuthNotConfigured, clearShopperHint, getShopperSession, setShopperHint } from '@mcloud/auth/shopper'
import { SHOPPER_HINT_COOKIE } from '@mcloud/auth/shopper-hint'
import { getActiveStoreId } from '@/lib/customer-auth'
import { shopperHasAcceptedTerms } from '@/lib/shopper-terms'

const headers = { 'Cache-Control': 'no-store' }

export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params
    const storeId = await getActiveStoreId(slug)
    if (!storeId) {
        return NextResponse.json({ error: 'Store not found' }, { status: 404, headers })
    }
    try {
        const session = await getShopperSession()
        // A custom-domain session is good only for the store it was made for.
        const signedIn = session && (session.storeId === null || session.storeId === storeId)
        // Keep the script-readable hint in step with the real session, so the browser asks again only
        // when someone may be signed in (CustomerAuthContext). Covers sessions made before the hint existed.
        const host = req.headers.get('host') ?? ''
        const hinted = req.cookies.has(SHOPPER_HINT_COOKIE)
        if (!signedIn) {
            const res = NextResponse.json({ email: null, needsTerms: false }, { headers })
            // Only for a session that is gone entirely: one made for another store (custom domain) stays.
            if (hinted && !session) clearShopperHint(res, host)
            return res
        }
        const needsTerms = !(await shopperHasAcceptedTerms(session.userId))
        const res = NextResponse.json({ email: session.email, needsTerms }, { headers })
        if (!hinted) setShopperHint(res, host)
        return res
    } catch (e) {
        if (e instanceof ShopperAuthNotConfigured) {
            return NextResponse.json({ error: 'Sign-in is not available right now.' }, { status: 503, headers })
        }
        throw e
    }
}
