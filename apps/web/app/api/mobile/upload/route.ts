// @route-kind: mobile
// POST /api/mobile/upload — upload a store image from a mobile app to the merchant B2 bucket.
// Accepts multipart/form-data: { file, bucket, path }
// Returns { url: string } — the URL to save (the storefront's /api/media while the bucket is private).
//
// Bucket must be 'store-assets' or 'product-images'. Path starts with the store id, e.g.
// `${storeId}/logo` or `${storeId}/${productId}/0`; the caller must be able to manage that store.
// Every upload gets a new, unique key, so it never replaces a file another page still shows.
import { NextResponse, type NextRequest } from 'next/server'
import { canManage, requireStoreAccessById } from '@mcloud/merchant/stores'
import { parseUploadKey, UPLOAD_BUCKETS, uniqueUploadKey } from '@mcloud/merchant/upload-key'
import { MOBILE_MAX_BYTES, mobileImageExt, storeMobileImage } from '@/lib/mobile-upload'
import { requireMobileUser } from '../_lib'

export async function POST(req: NextRequest) {
    const auth = await requireMobileUser(req)
    if (auth instanceof NextResponse) return auth

    let formData: FormData
    try {
        formData = await req.formData()
    } catch {
        return NextResponse.json({ error: 'Expected multipart/form-data' }, { status: 400 })
    }

    const file = formData.get('file')
    const bucket = formData.get('bucket')
    const path = formData.get('path')

    if (!(file instanceof File)) return NextResponse.json({ error: 'No file provided' }, { status: 400 })
    if (typeof bucket !== 'string' || !(UPLOAD_BUCKETS as readonly string[]).includes(bucket)) {
        return NextResponse.json({ error: 'Invalid bucket' }, { status: 400 })
    }
    const ext = mobileImageExt(file)
    if (!ext) {
        return NextResponse.json({ error: 'Unsupported file type. Use JPEG, PNG, WebP, or HEIC.' }, { status: 400 })
    }
    if (file.size > MOBILE_MAX_BYTES) {
        return NextResponse.json({ error: 'File too large. Maximum is 8 MB.' }, { status: 400 })
    }

    // `<bucket>/<storeId>/<path…>.<ext>`: the store id comes from the path and is checked below.
    const parsed = typeof path === 'string' ? parseUploadKey(`${bucket}/${path}.${ext}`) : null
    if (!parsed) return NextResponse.json({ error: 'Invalid path' }, { status: 400 })

    const access = await requireStoreAccessById(parsed.storeId, auth.user.id)
    if (access.error === 'not_found') return NextResponse.json({ error: 'Store not found' }, { status: 404 })
    if (access.error || !canManage(access.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const stored = await storeMobileImage(uniqueUploadKey(parsed.key, crypto.randomUUID().slice(0, 8)), file, 'mobile upload')
    if (!stored.ok) return NextResponse.json({ error: stored.error }, { status: stored.status })
    return NextResponse.json({ url: stored.url })
}
