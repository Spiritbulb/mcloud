// @route-kind: member
import { getSession } from '@mcloud/auth/server'
import { createClient } from '@mcloud/db/server'
import { NextResponse, NextRequest } from 'next/server'
import { requireStoreAccess } from '@mcloud/merchant/stores'
import { customerSearchFilter } from '@/lib/customer-search'

export async function GET(
    request: NextRequest,
    { params }: { params: Promise<{ slug: string }> }
) {
    const session = await getSession(request)
    if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const { slug } = await params
    const userId = session.user.id
    const supabase = await createClient()

    const { searchParams } = new URL(request.url)
    const q = searchParams.get('q') ?? ''
    const page = Math.max(1, Math.floor(Number(searchParams.get('page'))) || 1)
    const limit = 20
    const offset = (page - 1) * limit

    // Store or org member (the shared gate; the hand-rolled store_members lookup refused org owners).
    const access = await requireStoreAccess(slug, userId)
    if (access.error) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    // Build query
    let query = supabase
        .from('customers')
        .select(
            'id, first_name, last_name, email, phone, mpesa_phone, order_count, total_spent, tags, created_at',
            { count: 'exact' }
        )
        .eq('store_id', access.storeId)
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1)

    const filter = customerSearchFilter(q)
    if (filter) query = query.or(filter)

    const { data: customers, count, error } = await query

    if (error) {
        console.error('[customers fetch]', error.code, error.message)
        return NextResponse.json({ error: 'Failed to fetch customers' }, { status: 500 })
    }

    return NextResponse.json({ customers: customers ?? [], total: count ?? 0 })
}
