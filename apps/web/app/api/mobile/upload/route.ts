// @route-kind: mobile
// POST /api/mobile/upload — upload an image from the mobile app to Supabase Storage.
// Accepts multipart/form-data: { file, bucket, path }
// Returns { url: string } — the public URL of the uploaded file.
//
// Bucket must be 'store-assets' or 'product-images'.
// Path is `<storeId>/…`, e.g. `${storeId}/logo` or `${storeId}/${productId}/0`. The first segment must be
// a store the caller can manage (owner or admin); writes overwrite, but only inside that store.
import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@mcloud/db/server'
import { canManage, requireStoreAccessById } from '@mcloud/merchant/stores'
import { parseUploadKey } from '@mcloud/merchant/upload-key'
import { requireMobileUser } from '../_lib'

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
const MAX_SIZE = 8 * 1024 * 1024 // 8 MB

export async function POST(req: NextRequest) {
    const auth = await requireMobileUser(req)
    if (auth instanceof NextResponse) return auth

    let formData: FormData
    try {
        formData = await req.formData()
    } catch {
        return NextResponse.json({ error: 'Expected multipart/form-data' }, { status: 400 })
    }

    const file = formData.get('file') as File | null
    const bucket = formData.get('bucket') as string | null
    const path = formData.get('path') as string | null

    if (!file) return NextResponse.json({ error: 'No file provided' }, { status: 400 })
    if (!ALLOWED_TYPES.includes(file.type)) {
        return NextResponse.json({ error: 'Unsupported file type. Use JPEG, PNG, WebP, or HEIC.' }, { status: 400 })
    }
    if (file.size > MAX_SIZE) {
        return NextResponse.json({ error: 'File too large. Maximum is 8 MB.' }, { status: 400 })
    }

    const ext = file.name.split('.').pop()?.toLowerCase() ?? 'jpg'
    const parsed = parseUploadKey(`${bucket}/${path}.${ext}`)
    if (!parsed) return NextResponse.json({ error: 'Invalid bucket or path' }, { status: 400 })

    const access = await requireStoreAccessById(parsed.storeId, auth.user.id)
    if (access.error === 'not_found') return NextResponse.json({ error: 'Store not found' }, { status: 404 })
    if (access.error || !canManage(access.role)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const filePath = parsed.key.slice(parsed.bucket.length + 1)
    const supabase = await createClient()
    const arrayBuffer = await file.arrayBuffer()

    const { error: uploadError } = await supabase.storage
        .from(parsed.bucket)
        .upload(filePath, arrayBuffer, { contentType: file.type, upsert: true })

    if (uploadError) {
        console.error('[mobile upload]', uploadError.message)
        return NextResponse.json({ error: 'Upload failed' }, { status: 500 })
    }

    const { data: { publicUrl } } = supabase.storage.from(parsed.bucket).getPublicUrl(filePath)
    const url = `${publicUrl}?t=${Date.now()}`

    return NextResponse.json({ url })
}
