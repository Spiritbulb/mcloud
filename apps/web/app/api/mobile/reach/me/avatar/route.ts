// @route-kind: mobile
// POST /api/mobile/reach/me/avatar — multipart `file`; stores the caller's Reach photo in the public
// `avatars` bucket under reach/<userId>/ (personal, not store-scoped) and saves it on reach_profiles.
import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@mcloud/db/server'
import { fail, requireMobileUser } from '../../../_lib'

const BUCKET = 'avatars'
const MAX_SIZE = 5 * 1024 * 1024 // 5 MB, same as /api/account/avatar
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }

export async function POST(req: NextRequest) {
    const auth = await requireMobileUser(req)
    if (auth instanceof NextResponse) return auth

    const formData = await req.formData().catch(() => null)
    const file = formData?.get('file')
    if (!(file instanceof File)) return fail(400, 'No file provided.')
    const ext = EXT[file.type]
    if (!ext) return fail(400, 'Invalid file type. Use JPEG, PNG or WebP.')
    if (file.size > MAX_SIZE) return fail(400, 'File too large. Maximum size is 5 MB.')

    // User ids can be legacy `auth0|…`; keep the storage key to safe characters.
    const safeId = auth.user.id.replace(/[^A-Za-z0-9_-]/g, '_')
    const path = `reach/${safeId}/avatar-${Date.now()}.${ext}`

    const supabase = await createClient()
    const { error: uploadError } = await supabase.storage
        .from(BUCKET)
        .upload(path, await file.arrayBuffer(), { contentType: file.type })
    if (uploadError) {
        console.error('[reach avatar upload]', uploadError.message)
        return fail(500, 'Upload failed.')
    }

    const { data: { publicUrl } } = supabase.storage.from(BUCKET).getPublicUrl(path)
    const { error } = await supabase
        .from('reach_profiles')
        .upsert(
            { user_id: auth.user.id, avatar_url: publicUrl, updated_at: new Date().toISOString() },
            { onConflict: 'user_id' },
        )
    if (error) return fail(500, 'Could not save your photo')
    return NextResponse.json({ avatarUrl: publicUrl })
}
