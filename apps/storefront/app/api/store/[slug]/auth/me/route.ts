// @route-kind: public — returns only the caller's own shopper email and terms status from their cookie
// app/api/store/[slug]/auth/me/route.ts
//
// How the browser learns who is signed in, so public store pages can stay cached. Reads the
// session only: it never creates a `customers` row. `needsTerms` is true for a signed-in identity
// that has not yet accepted the Reach shopper terms; the browser then shows the consent step.

import { NextRequest, NextResponse } from 'next/server'
import { ShopperAuthNotConfigured, getShopperSession } from '@mcloud/auth/shopper'
import { getActiveStoreId } from '@/lib/customer-auth'
import { shopperHasAcceptedTerms } from '@/lib/shopper-terms'

const headers = { 'Cache-Control': 'no-store' }

export async function GET(_req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params
    const storeId = await getActiveStoreId(slug)
    if (!storeId) {
        return NextResponse.json({ error: 'Store not found' }, { status: 404, headers })
    }
    try {
        const session = await getShopperSession()
        // A custom-domain session is good only for the store it was made for.
        const signedIn = session && (session.storeId === null || session.storeId === storeId)
        if (!signedIn) return NextResponse.json({ email: null, needsTerms: false }, { headers })
        const needsTerms = !(await shopperHasAcceptedTerms(session.userId))
        return NextResponse.json({ email: session.email, needsTerms }, { headers })
    } catch (e) {
        if (e instanceof ShopperAuthNotConfigured) {
            return NextResponse.json({ error: 'Sign-in is not available right now.' }, { status: 503, headers })
        }
        throw e
    }
}
