// @route-kind: mobile
// GET/PATCH /api/mobile/reach/me/profile — the caller's Reach-only profile (name, photo, "News and offers" opt-out).
// Stored in reach_profiles, keyed on the authenticated user id. Name/photo fall back to the WorkOS values.
import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@mcloud/db/server'
import type { AuthUser } from '@mcloud/auth/types'
import { fail, requireMobileUser } from '../../../_lib'
import { objectUrl } from '@mcloud/merchant/b2'
import { AVATAR_PREFIX, userKeySegment } from '@mcloud/merchant/upload-key'
import { validateReachProfile } from '@/lib/reach/profile-logic'

type Row = { name: string | null; avatar_url: string | null; marketing_push_opt_out: boolean } | null

function shape(user: AuthUser, row: Row) {
    return {
        profile: {
            name: row?.name ?? user.name ?? null,
            avatarUrl: row?.avatar_url ?? user.avatarUrl ?? null,
            email: user.email,
            marketingOptOut: row?.marketing_push_opt_out ?? false,
        },
    }
}

export async function GET(req: NextRequest) {
    const auth = await requireMobileUser(req)
    if (auth instanceof NextResponse) return auth

    const supabase = await createClient()
    const { data, error } = await supabase
        .from('reach_profiles')
        .select('name, avatar_url, marketing_push_opt_out')
        .eq('user_id', auth.user.id)
        .maybeSingle()
    if (error) return fail(500, 'Could not load your profile')
    return NextResponse.json(shape(auth.user, data), { headers: { 'Cache-Control': 'no-store' } })
}

export async function PATCH(req: NextRequest) {
    const auth = await requireMobileUser(req)
    if (auth instanceof NextResponse) return auth

    // Never trust a client-provided URL: only the caller's own uploaded photos (B2, see ../avatar) or,
    // for photos saved before the move, this project's public Supabase avatars bucket are accepted.
    const avatarPrefixes = [
        objectUrl(`${AVATAR_PREFIX}/${userKeySegment(auth.user.id)}/`),
        `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/avatars/`,
    ]
    const input = validateReachProfile(await req.json().catch(() => null), avatarPrefixes)
    if (!input.ok) return fail(400, input.error)

    const patch: { name?: string | null; avatar_url?: string | null; marketing_push_opt_out?: boolean } = {}
    if (input.name !== undefined) patch.name = input.name
    if (input.avatarUrl !== undefined) patch.avatar_url = input.avatarUrl
    if (input.marketingOptOut !== undefined) patch.marketing_push_opt_out = input.marketingOptOut

    const supabase = await createClient()
    const { data, error } = await supabase
        .from('reach_profiles')
        .upsert(
            { user_id: auth.user.id, ...patch, updated_at: new Date().toISOString() },
            { onConflict: 'user_id' },
        )
        .select('name, avatar_url, marketing_push_opt_out')
        .single()
    if (error) return fail(500, 'Could not save your profile')
    return NextResponse.json(shape(auth.user, data), { headers: { 'Cache-Control': 'no-store' } })
}
