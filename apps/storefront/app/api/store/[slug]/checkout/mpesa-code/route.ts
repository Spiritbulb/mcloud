// @route-kind: public — public shopper action; server re-prices and validates, scoped to the store
// app/api/store/[slug]/checkout/mpesa-code/route.ts
// Attaches a customer-submitted M-Pesa transaction code to an already-created
// order (the second half of the manual M-Pesa flow). Server-side so the browser
// no longer writes to orders with the anon key. Scoped to the store + order_number;
// merges into metadata without trusting any other order field from the client.
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@mcloud/db/server'
import { getActiveStoreId } from '@/lib/customer-auth'
import { getStoreManagerUserIds } from '@mcloud/merchant/store-managers'
import { sendPushToUsers } from '@mcloud/merchant/send-push'
import { isRejectedCode, mpesaCodeSubmission } from '@/lib/mpesa-code-logic'
import { withMetadataGuards } from '@mcloud/merchant/order-guards'


const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
}

const noStore = { 'Cache-Control': 'no-store', ...corsHeaders }

export async function OPTIONS() {
    return new NextResponse(null, { status: 204, headers: corsHeaders })
}


export async function POST(
    req: NextRequest,
    { params }: { params: Promise<{ slug: string }> },
) {
    const { slug } = await params
    let body: { orderNumber?: unknown; code?: unknown }
    try {
        body = await req.json()
    } catch {
        return NextResponse.json({ error: 'Invalid body' }, { status: 400, headers: noStore })
    }
    const orderNumber = typeof body.orderNumber === 'string' ? body.orderNumber : ''
    const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : ''
    if (!orderNumber || !code) {
        return NextResponse.json({ error: 'orderNumber and code are required' }, { status: 400, headers: noStore })
    }

    const storeId = await getActiveStoreId(slug)
    if (!storeId) return NextResponse.json({ error: 'Store not found' }, { status: 404, headers: noStore })

    const admin = await createClient()
    const { data: order } = await admin
        .from('orders')
        .select('id, status, metadata, total, currency')
        .eq('store_id', storeId)
        .eq('order_number', orderNumber)
        .maybeSingle()
    if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404, headers: noStore })

    const submission = mpesaCodeSubmission(order)
    if (!submission.ok) {
        return submission.reason === 'not_payable'
            ? NextResponse.json({ error: 'This order is no longer waiting for payment' }, { status: 409, headers: noStore })
            : NextResponse.json({ error: 'Too many codes submitted. Contact the store.' }, { status: 429, headers: noStore })
    }

    const prevMeta = (order.metadata && typeof order.metadata === 'object' ? order.metadata : {}) as Record<string, unknown>
    if (isRejectedCode(prevMeta, code)) {
        return NextResponse.json({ error: "The store couldn't find that code. Check it and send the right one." }, { status: 400, headers: noStore })
    }
    const update = admin
        .from('orders')
        .update({
            metadata: {
                ...prevMeta,
                payment_method: 'MPESA',
                payment_status: 'submitted',
                mpesa_transaction_code: code,
                mpesa_code_submissions: submission.count,
            },
        })
        .eq('id', order.id)
        .eq('status', 'pending')
    // Compare-and-set on what was read: of several requests at once, only one lands (and only it pushes).
    const { data: written } = await withMetadataGuards(update, prevMeta).select('id').maybeSingle()
    if (!written) {
        return NextResponse.json({ error: 'This order just changed. Reload the page and try again.' }, { status: 409, headers: noStore })
    }

    if (!submission.notify) return NextResponse.json({ ok: true }, { headers: noStore })

    // Notify store managers that a code needs verification — this is an action
    // prompt, not an informational "new order" push, since nothing is confirmed
    // yet. Best-effort, never blocks the customer-facing response.
    void (async () => {
        const userIds = await getStoreManagerUserIds(storeId)
        if (!userIds.length) return
        await sendPushToUsers(userIds, {
            title: 'Payment code submitted',
            body: `${orderNumber} · ${order.currency} ${Number(order.total).toLocaleString()}, verify M-Pesa code`,
            data: { storeSlug: slug, type: 'mpesa_code_submitted', orderId: order.id },
        })
    })().catch(() => {})

    return NextResponse.json({ ok: true }, { headers: noStore })
}