// @route-kind: public — clears the caller's own shopper cookie
// app/api/store/[slug]/auth/signout/route.ts

import { NextRequest, NextResponse } from 'next/server'
import { clearShopperCookie } from '@mcloud/auth/shopper'
import { getActiveStoreId } from '@/lib/customer-auth'

const headers = { 'Cache-Control': 'no-store' }

export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params
    if (!(await getActiveStoreId(slug))) {
        return NextResponse.json({ error: 'Store not found' }, { status: 404, headers })
    }
    const res = new NextResponse(null, { status: 204, headers })
    clearShopperCookie(res, req.headers.get('host') ?? '')
    return res
}
