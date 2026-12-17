// @route-kind: mobile
// GET  /api/mobile/orgs — orgs the authenticated mobile user belongs to.
// POST /api/mobile/orgs — create a new org and add caller as owner.
import { type NextRequest } from 'next/server'
import { NextResponse } from 'next/server'
import { listUserOrgs } from '@/lib/merchant/orgs'
import { createOrgForUser } from '@mcloud/merchant/stores'
import { fail, requireMobileUser } from '../_lib'

export async function GET(req: NextRequest) {
    const auth = await requireMobileUser(req)
    if (auth instanceof NextResponse) return auth

    const orgs = await listUserOrgs(auth.user.id)
    return NextResponse.json({ orgs }, {
        headers: { 'Cache-Control': 'no-store' },
    })
}

export async function POST(req: NextRequest) {
    const auth = await requireMobileUser(req)
    if (auth instanceof NextResponse) return auth

    const body = (await req.json().catch(() => null)) as { name?: string } | null
    if (!body?.name?.trim() || body.name.trim().length < 2) {
        return fail(400, 'Name must be at least 2 characters.')
    }

    const created = await createOrgForUser(body.name, auth.user.id)
    if (created.error !== null) return fail(500, created.error)
    const { org } = created

    return NextResponse.json({ org: { id: org.id, slug: org.slug } }, { status: 201 })
}
