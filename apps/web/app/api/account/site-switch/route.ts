// @route-kind: session — reports only whether the caller is a platform admin
// GET /api/account/site-switch -> { admin: boolean }
// Lets the static staging bar show the staging <-> live link to admins only.
import { NextResponse, type NextRequest } from 'next/server'
import { getSession } from '@mcloud/auth/server'
import { isPlatformAdmin } from '@/lib/reach/admin'

export async function GET(request: NextRequest) {
    const session = await getSession(request)
    const admin = session?.user ? await isPlatformAdmin(session.user.id) : false
    return NextResponse.json({ admin }, { headers: { 'Cache-Control': 'private, no-store' } })
}
