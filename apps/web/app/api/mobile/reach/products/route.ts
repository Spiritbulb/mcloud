// @route-kind: mobile
// GET /api/mobile/reach/products?area=<areaId> — products of the approved stores that deliver to that area
// (all approved stores when no area is given), with vendor, stock and buyer price
import { NextResponse, type NextRequest } from 'next/server'
import { loadVendorIndex } from '@/lib/reach/catalog'
import { BUYER_PRODUCT_COLS, toBuyerProduct, vendorForProduct } from '@/lib/reach/catalog-logic'
import { reachDb } from '@/lib/reach/db'
import { REACH_STORE_ID } from '@/lib/reach/store-config'
import { fail, requireMobileUserOrShopper } from '../../_lib'
import { readAllPages } from '@mcloud/merchant/read-all-pages'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(req: NextRequest) {
    const auth = await requireMobileUserOrShopper(req)
    if (auth instanceof NextResponse) return auth

    const db = await reachDb()

    // The area the buyer is shopping from (?area=<id>): only vendors that deliver there are shown.
    const areaId = req.nextUrl.searchParams.get('area')
    if (areaId && !UUID_RE.test(areaId)) return fail(400, 'Invalid area')

    let index
    try {
        index = await loadVendorIndex(db, areaId)
    } catch (e) {
        return fail(500, e instanceof Error ? e.message : 'Could not load vendors')
    }

    // Every active product of a listed store, plus the marketplace store's own (legacy) products.
    const storeIds = [...index.byStore.keys(), REACH_STORE_ID]
    // Paged: the marketplace has more products than one PostgREST read returns (1000).
    const { data: products, error } = await readAllPages((from, to) => db
        .from('products')
        .select(BUYER_PRODUCT_COLS)
        .in('store_id', storeIds)
        .eq('is_active', true)
        .order('name')
        .order('id')
        .range(from, to))
    if (error) {
        console.error('[reach products]', error)
        return fail(500, 'Could not load products')
    }

    const shaped = (products ?? [])
        .map((p: any) => ({ p, vendor: vendorForProduct(p, index) }))
        .filter((x: any) => x.vendor) // not on the marketplace: unlisted store, or an unassigned legacy product
        .map(({ p, vendor }: any) => toBuyerProduct(p, vendor))

    return NextResponse.json({ products: shaped }, { headers: { 'Cache-Control': 'no-store' } })
}