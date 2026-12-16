'use server'
// Admin Cancel and Delete on the Orders page. Server actions are public POST endpoints, so the
// admin check lives here, and the rules in lib/admin-order-logic.ts are checked again against the
// stored order before anything is written. Every change is audited after it succeeds.
import { getSession } from '@mcloud/auth/server'
import { createClient } from '@mcloud/db/server'
import type { Json } from '@mcloud/db/types'
import { revalidatePath } from 'next/cache'
import { headers } from 'next/headers'
import { recordAudit } from '@/lib/audit'
import { clientIp } from '@/lib/audit-logic'
import { canCancel, canDelete, cancelReason } from '@/lib/admin-order-logic'
import { withMetadataGuards } from '@mcloud/merchant/order-guards'

// Tables other than order_items that point at an order (database.types.ts). Any row in one keeps the order.
const LINKED_TABLES = ['payment_links', 'payment_transactions', 'product_reviews', 'reach_payments', 'reach_vendor_payouts', 'store_analytics', 'whatsapp_messages'] as const

type Result = { ok: true } | { ok: false; error: string }

async function admin() {
    const session = await getSession()
    if (!session?.user) return null
    const supabase = await createClient()
    const { data: me } = await supabase.from('users').select('role').eq('id', session.user.id).single()
    return me?.role === 'admin' ? session.user : null
}

async function loadOrder(orderId: unknown) {
    if (typeof orderId !== 'string' || !orderId) return null
    const supabase = await createClient()
    const { data } = await supabase
        .from('orders')
        .select('id, order_number, store_id, status, fulfillment_status, total, currency, metadata')
        .eq('id', orderId)
        .maybeSingle()
    return data
}

export async function cancelOrder(orderId: string, reason: string): Promise<Result> {
    const user = await admin()
    if (!user) return { ok: false, error: 'Forbidden' }
    const why = cancelReason(reason)
    if (!why) return { ok: false, error: 'Give a reason of 3 to 200 characters.' }
    const order = await loadOrder(orderId)
    if (!order) return { ok: false, error: 'Order not found' }
    if (!canCancel(order)) return { ok: false, error: 'This order is already cancelled or refunded.' }

    const meta = (order.metadata && typeof order.metadata === 'object' && !Array.isArray(order.metadata) ? order.metadata : {}) as Record<string, unknown>
    const now = new Date().toISOString()
    const supabase = await createClient()
    let update = supabase
        .from('orders')
        .update({
            status: 'cancelled',
            updated_at: now,
            metadata: { ...meta, cancelled_by: 'admin', cancelled_from: order.status, cancel_reason: why, cancelled_at: now } as Json,
        })
        .eq('id', order.id)
    // Only from the status we read, so a payment settling in between isn't overwritten unseen.
    update = order.status === null ? update.is('status', null) : update.eq('status', order.status)
    // ...and over the payment details as read, so a callback landing meanwhile isn't erased.
    const { data, error } = await withMetadataGuards(update, order.metadata).select('id').maybeSingle()
    if (error || !data) return { ok: false, error: 'This order just changed. Reload and try again.' }

    await recordAudit({
        actor: { id: user.id, email: user.email },
        action: 'order.cancel',
        targetType: 'order',
        targetId: order.id,
        summary: `Cancelled ${order.order_number} on store ${order.store_id}: ${why}`,
        before: { status: order.status, fulfillment_status: order.fulfillment_status, total: order.total, currency: order.currency },
        after: { status: 'cancelled', reason: why },
        ip: clientIp(await headers()),
    })
    revalidatePath('/admin/orders')
    return { ok: true }
}

export async function deleteOrder(orderId: string): Promise<Result> {
    const user = await admin()
    if (!user) return { ok: false, error: 'Forbidden' }
    const order = await loadOrder(orderId)
    if (!order) return { ok: false, error: 'Order not found' }
    if (!canDelete(order)) return { ok: false, error: 'Only unpaid orders with no payment or M-Pesa code can be deleted. Cancel it instead.' }

    const supabase = await createClient()
    // Check every other table first, so a refusal never leaves the order without its lines.
    for (const table of LINKED_TABLES) {
        const { count, error } = await supabase.from(table).select('order_id', { count: 'exact', head: true }).eq('order_id', order.id)
        if (error) return { ok: false, error: 'Could not check what points at this order. Try again.' }
        if (count) return { ok: false, error: 'Other records point at this order. Cancel it instead.' }
    }
    // Still unpaid and untouched since it was read: a code or payment landing meanwhile keeps it.
    const remove = () =>
        withMetadataGuards(supabase.from('orders').delete().eq('id', order.id).in('status', ['pending', 'cancelled']), order.metadata)
            .select('id').maybeSingle()
    let res = await remove()
    // Its own lines block it only if their foreign key doesn't cascade: remove them, then the order.
    if (res.error?.code === '23503' && res.error.message.includes('order_items')) {
        const { error: itemsError } = await supabase.from('order_items').delete().eq('order_id', order.id)
        if (itemsError) return { ok: false, error: 'Could not delete the order. Try again.' }
        res = await remove()
    }
    if (res.error?.code === '23503') return { ok: false, error: 'Other records point at this order. Cancel it instead.' }
    if (res.error || !res.data) return { ok: false, error: 'This order just changed. Reload and try again.' }

    await recordAudit({
        actor: { id: user.id, email: user.email },
        action: 'order.delete',
        targetType: 'order',
        targetId: order.id,
        summary: `Deleted ${order.order_number} on store ${order.store_id}`,
        before: { order_number: order.order_number, status: order.status, total: order.total, currency: order.currency },
        ip: clientIp(await headers()),
    })
    revalidatePath('/admin/orders')
    return { ok: true }
}
