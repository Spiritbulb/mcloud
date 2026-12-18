// @route-kind: public — returns only the caller's own shopper email from their cookie
// app/api/store/[slug]/auth/me/route.ts
//
// How the browser learns who is signed in, so public store pages can stay cached. Reads the
// session only: it never creates a `customers` row.

import { NextRequest, NextResponse } from 'next/server'
import { ShopperAuthNotConfigured, getShopperSession } from '@mcloud/auth/shopper'
import { getActiveStoreId } from '@/lib/customer-auth'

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
        return NextResponse.json({ email: signedIn ? session.email : null }, { headers })
    } catch (e) {
        if (e instanceof ShopperAuthNotConfigured) {
            return NextResponse.json({ error: 'Sign-in is not available right now.' }, { status: 503, headers })
        }
        throw e
    }
}
