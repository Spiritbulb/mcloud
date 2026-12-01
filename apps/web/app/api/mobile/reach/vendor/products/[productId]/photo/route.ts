// @route-kind: mobile
// POST /api/mobile/reach/vendor/products/[productId]/photo — a vendor uploads a photo for one of their
// own products. multipart/form-data with `file`. Returns { url }; the app then saves it on the product.
//
// Stored in the merchant B2 bucket. Unlike /api/mobile/upload (store owners and admins), this lets any
// vendor of the product's store upload, so it proves the product is the vendor's and builds the key
// itself: product-images/<storeId>/products/<productId>/<random>.<ext>, the platform's
// `<bucket>/<storeId>/…` convention. A new random name per upload, so one vendor can never overwrite
// another store's file or an earlier photo that is still on a live page.
import { NextResponse, type NextRequest } from 'next/server'
import { ownedProductIds } from '@/lib/reach/catalog'
import { reachDb } from '@/lib/reach/db'
import { vendorFor } from '@/lib/reach/vendor'
import { MOBILE_MAX_BYTES, mobileImageExt, storeMobileImage } from '@/lib/mobile-upload'
import { fail, requireMobileUser } from '../../../../../_lib'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function POST(req: NextRequest, { params }: { params: Promise<{ productId: string }> }) {
    const auth = await requireMobileUser(req)
    if (auth instanceof NextResponse) return auth

    const vendor = await vendorFor(auth.user.id)
    if (!vendor) return fail(403, 'Not a vendor')

    const { productId } = await params
    if (!UUID_RE.test(productId)) return fail(400, 'Invalid product')

    const form = await req.formData().catch(() => null)
    const file = form?.get('file')
    if (!(file instanceof File)) return fail(400, 'No file provided')
    const ext = mobileImageExt(file)
    if (!ext) return fail(400, 'Use a JPEG, PNG, WebP or HEIC photo')
    if (file.size > MOBILE_MAX_BYTES) return fail(400, 'That photo is too large (8 MB max)')

    const db = await reachDb()
    const owned = await ownedProductIds(db, vendor, [productId])
    if (!owned.has(productId)) return fail(403, 'This product is not yours')

    const { data: product } = await db.from('products').select('store_id').eq('id', productId).single()
    if (!product) return fail(404, 'Product not found')

    const key = `product-images/${product.store_id}/products/${productId}/${crypto.randomUUID()}.${ext}`
    const stored = await storeMobileImage(key, file, 'reach photo upload')
    if (!stored.ok) return fail(stored.status, stored.error)
    return NextResponse.json({ url: stored.url })
}
