import { sendPushToUsers } from '@mcloud/merchant/send-push'
import type { ApprovalStatus } from '@mcloud/merchant/reach-approval'
import { recordAudit } from '@/lib/audit'
import { reachDb } from './db'

// Best-effort pushes for Reach events. sendPushToUsers already swallows delivery errors, and every
// lookup here is wrapped too: a notification must never fail the request that caused it.

/** Everyone who works for a vendor in the app (anyone who joined with one of its keys). */
async function vendorStaff(vendorId: string): Promise<string[]> {
    const db = await reachDb()
    const { data } = await db.from('reach_vendor_members').select('user_id').eq('vendor_id', vendorId)
    return (data ?? []).map((m: { user_id: string }) => m.user_id)
}

export async function notifyVendorDecision(vendorId: string, name: string, status: ApprovalStatus, note: string | null) {
    try {
        const copy: Partial<Record<ApprovalStatus, { title: string; body: string }>> = {
            approved: { title: `${name} is live on Reach`, body: 'Shoppers in your area can now order from you.' },
            rejected: { title: `${name} needs changes`, body: note ?? 'Open the app to see what to fix.' },
            suspended: { title: `${name} has been paused`, body: note ?? 'Contact Reach support for details.' },
        }
        const message = copy[status]
        if (!message) return
        await sendPushToUsers(await vendorStaff(vendorId), { ...message, data: { type: 'listing', status } })
    } catch (e) {
        console.error('[reach notify] decision', e)
    }
}

export async function notifyVendorPaid(vendorId: string, amountKes: number, ref: string) {
    try {
        await sendPushToUsers(await vendorStaff(vendorId), {
            title: 'Payout sent',
            body: `KES ${amountKes.toLocaleString()} was sent to your M-Pesa (${ref}).`,
            data: { type: 'payout' },
        })
    } catch (e) {
        console.error('[reach notify] payout', e)
    }
}

/** A buyer's payment cleared: tell each vendor on the order to start preparing it. */
export async function notifyOrderPaid(orderId: string) {
    try {
        const db = await reachDb()
        const { data: payouts } = await db.from('reach_vendor_payouts').select('vendor_id').eq('order_id', orderId)
        const { data: order } = await db.from('orders').select('order_number').eq('id', orderId).maybeSingle()
        for (const p of payouts ?? []) {
            await sendPushToUsers(await vendorStaff(p.vendor_id), {
                title: 'New order',
                body: `${order?.order_number ?? 'An order'} is paid and waiting for you to deliver.`,
                data: { type: 'order', orderId },
            })
        }
    } catch (e) {
        console.error('[reach notify] order', e)
    }
}

/** A store asked to be listed: tell the platform admins there is something to review. */
export async function notifyAdminsOfRequest(storeName: string) {
    try {
        const db = await reachDb()
        const { data } = await db.from('users').select('id').eq('role', 'admin')
        await sendPushToUsers((data ?? []).map((u: { id: string }) => u.id), {
            title: 'New store to review',
            body: `${storeName} asked to be listed on Reach.`,
            data: { type: 'review' },
        })
    } catch (e) {
        console.error('[reach notify] admins', e)
    }
}

type Actor = { id: string; email?: string | null }

/** The user who owns the store behind a Reach vendor, or null. */
async function vendorOwner(vendorId: string): Promise<{ ownerId: string | null; storeName: string | null }> {
    const db = await reachDb()
    const { data } = await db.from('reach_vendors').select('name, stores(owner_id, name)').eq('id', vendorId).maybeSingle()
    const store = Array.isArray(data?.stores) ? data.stores[0] : data?.stores
    return { ownerId: store?.owner_id ?? null, storeName: store?.name ?? data?.name ?? null }
}

const maskPhone = (p: string | null) => (p ? `${p.slice(0, 4)}•••${p.slice(-3)}` : 'none')

/**
 * Where Reach sends a store's money changed. Only the owner may change it (saveReachLocation), so
 * the push is a safeguard against a taken-over account; the audit entry is the record.
 */
export async function noticePayoutPhoneChanged(input: {
    actor: Actor
    vendorId: string
    from: string | null
    to: string | null
    ip?: string | null
}) {
    await recordAudit({
        actor: input.actor,
        action: 'reach.payout_phone.change',
        targetType: 'reach_vendor',
        targetId: input.vendorId,
        summary: `Reach payout number changed from ${maskPhone(input.from)} to ${maskPhone(input.to)}`,
        before: { payout_phone: input.from },
        after: { payout_phone: input.to },
        ip: input.ip ?? null,
    })
    try {
        const { ownerId, storeName } = await vendorOwner(input.vendorId)
        if (!ownerId) return
        await sendPushToUsers([ownerId], {
            title: 'Payout number changed',
            body: `Reach will now pay ${storeName ?? 'your store'} at ${maskPhone(input.to)}. If this wasn't you, contact Reach support now.`,
            data: { type: 'payout' },
        })
    } catch (e) {
        console.error('[reach notify] payout phone', e)
    }
}

/**
 * A vendor marked their part of an order delivered, which releases its escrow (owed to them). Audited
 * every time; the owner is told when someone else on their team did it.
 */
export async function noticeDeliveryReleased(input: { actor: Actor; vendorId: string; orderId: string; ip?: string | null }) {
    await recordAudit({
        actor: input.actor,
        action: 'reach.order.deliver',
        targetType: 'reach_vendor',
        targetId: input.vendorId,
        summary: `Reach order ${input.orderId} marked delivered; escrow released`,
        after: { order_id: input.orderId },
        ip: input.ip ?? null,
    })
    try {
        const { ownerId } = await vendorOwner(input.vendorId)
        if (!ownerId || ownerId === input.actor.id) return
        const db = await reachDb()
        const { data: order } = await db.from('orders').select('order_number').eq('id', input.orderId).maybeSingle()
        await sendPushToUsers([ownerId], {
            title: 'Order marked delivered',
            body: `${order?.order_number ?? 'An order'} was marked delivered by your team, so its payment is now owed to you.`,
            data: { type: 'payout' },
        })
    } catch (e) {
        console.error('[reach notify] delivery', e)
    }
}
