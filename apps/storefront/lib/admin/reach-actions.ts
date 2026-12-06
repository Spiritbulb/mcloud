'use server'
// Reach marketplace controls for the store dashboard. The logic lives in
// @mcloud/merchant/reach-listing (shared with the Reach app's API); these actions authorize the
// caller against the store (see ./access) and hand it the authorized store id.
import { createClient } from '@mcloud/db/server'
import * as listing from '@mcloud/merchant/reach-listing'
import { sendPushToUsers } from '@mcloud/merchant/send-push'
import { requireManagedStore, type ActionResult } from './access'

export type { ReachKey, ReachStatus } from '@mcloud/merchant/reach-listing'

export async function getReachStatus(storeId: string): Promise<({ ok: true } & listing.ReachStatus) | { ok: false; error: string }> {
    const gate = await requireManagedStore(storeId)
    if (!gate.ok) return gate
    return listing.getReachStatus(await createClient(), gate.storeId)
}

/**
 * Where the store delivers from and to, and where Reach sends its money. Changing the home area of a
 * store that is already approved sends it back for review: approval was for that place.
 */
export async function saveReachLocation(
    storeId: string,
    input: { areaId: unknown; extraAreaIds: unknown; payoutPhone: unknown },
): Promise<ActionResult> {
    const gate = await requireManagedStore(storeId)
    if (!gate.ok) return gate
    const db = await createClient()
    // Where Reach sends the money is owner-only, audited, and the owner is told (owner's decision,
    // 2026-12-04; same rules as web's /api/mobile/reach/vendor/store).
    const saved = await listing.saveReachLocation(db, gate.storeId, input, { canChangePayoutPhone: gate.role === 'owner' })
    if (!saved.ok) return saved
    try {
        if (saved.payoutPhoneChanged) {
            const vendor = await listing.vendorOfStore(db, gate.storeId)
            const { data: store } = await db.from('stores').select('name, owner_id').eq('id', gate.storeId).maybeSingle()
            const mask = (p: string | null) => (p ? `${p.slice(0, 4)}•••${p.slice(-3)}` : 'none')
            await db.from('admin_audit_log').insert({
                actor_id: gate.userId,
                action: 'reach.payout_phone.change',
                target_type: 'reach_vendor',
                target_id: vendor?.id ?? null,
                summary: `Reach payout number changed from ${mask(saved.payoutPhoneChanged.from)} to ${mask(saved.payoutPhoneChanged.to)}`,
                before: { payout_phone: saved.payoutPhoneChanged.from },
                after: { payout_phone: saved.payoutPhoneChanged.to },
            })
            if (store?.owner_id) {
                await sendPushToUsers([store.owner_id], {
                    title: 'Payout number changed',
                    body: `Reach will now pay ${store.name} at ${mask(saved.payoutPhoneChanged.to)}. If this wasn't you, contact Reach support now.`,
                    data: { type: 'payout' },
                })
            }
        }
        if (saved.sentForReview) {
            const { data: admins } = await db.from('users').select('id').eq('role', 'admin')
            await sendPushToUsers((admins ?? []).map((u: { id: string }) => u.id), {
                title: 'New store to review',
                body: 'A store moved its area and is waiting for review on Reach.',
                data: { type: 'review' },
            })
        }
    } catch (e) {
        // A notice or audit failure must not undo a saved change.
        console.error('[reach] payout/review notice failed', e)
    }
    return { ok: true }
}

/** "List my store" is a request. Reach approves it before shoppers see anything. */
export async function setReachListed(storeId: string, listed: boolean): Promise<ActionResult> {
    const gate = await requireManagedStore(storeId)
    if (!gate.ok) return gate
    if (typeof listed !== 'boolean') return { ok: false, error: 'Invalid request' }
    const db = await createClient()
    const result = await listing.setReachListed(db, gate.storeId, listed)
    if (!result.ok) return result
    if (result.asked) await notifyReachAdmins(db, result.storeName ?? 'A store')
    return { ok: true }
}

export async function createStoreKey(storeId: string, label: unknown): Promise<ActionResult<{ key: string }>> {
    const gate = await requireManagedStore(storeId)
    if (!gate.ok) return gate
    return listing.createStoreKey(await createClient(), gate.storeId, label, gate.userId)
}

export async function revokeStoreKey(storeId: string, keyId: unknown): Promise<ActionResult> {
    const gate = await requireManagedStore(storeId)
    if (!gate.ok) return gate
    return listing.revokeStoreKey(await createClient(), gate.storeId, keyId)
}

/** Tell the Reach admins there is something to review. Best effort. */
async function notifyReachAdmins(db: Awaited<ReturnType<typeof createClient>>, storeName: string) {
    try {
        const { data: admins } = await db.from('users').select('id').eq('role', 'admin')
        await sendPushToUsers((admins ?? []).map((u: { id: string }) => u.id), {
            title: 'New store to review',
            body: `${storeName} asked to be listed on Reach.`,
            data: { type: 'review' },
        })
    } catch {
        // never fail the owner's request over a notification
    }
}
