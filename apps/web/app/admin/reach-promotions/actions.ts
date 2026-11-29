'use server'

import { getSession } from '@mcloud/auth/server'
import { createClient } from '@mcloud/db/server'
import { sendPushToUsers } from '@mcloud/merchant/send-push'
import { headers } from 'next/headers'
import { recordAudit } from '@/lib/audit'
import { clientIp } from '@/lib/audit-logic'
import { getReachRecipientIds, getSelfStatus } from './data'
import { DUPLICATE_WINDOW_MS, isDuplicatePromotion, validatePromotion } from './promo-logic'

export type PromoResult = { ok: boolean; error?: string; message?: string }

/** Server actions are public POST endpoints, so the admin check lives here, not only in the layout. */
async function admin() {
    const session = await getSession()
    if (!session?.user) return { error: 'Not signed in' as const }
    const supabase = await createClient()
    const { data: me } = await supabase.from('users').select('role').eq('id', session.user.id).single()
    if (me?.role !== 'admin') return { error: 'Forbidden' as const }
    return { user: session.user }
}

/** Only to the signed-in admin, still through the Reach opt-out filter. Not audited: nobody else receives it. */
export async function sendReachTest(title: string, message: string): Promise<PromoResult> {
    const a = await admin()
    if ('error' in a) return { ok: false, error: a.error }
    const v = validatePromotion(title, message)
    if (!v.ok) return { ok: false, error: v.error }

    const me = await getSelfStatus(a.user.id)
    if (!me.hasToken) return { ok: false, error: 'You have no Reach device registered. Open Reach on your phone and sign in.' }
    if (me.optedOut) return { ok: false, error: 'You turned off News and offers in Reach, so the test was not sent.' }

    const out = await sendPushToUsers([a.user.id], { title: v.title, body: v.message, channelId: 'promotions', app: 'reach' })
    if (out.failed) return { ok: false, error: 'The test could not be sent. Try again.' }
    return { ok: true, message: 'Test sent to your Reach device.' }
}

/**
 * Sends to every Reach user who has not opted out. Recipients are recomputed here; the browser
 * only supplies the text. A repeat of identical text within 10 minutes is refused, checked against
 * the audit log (shared by every server instance, unlike an in-memory guard on serverless).
 */
export async function sendReachPromotion(title: string, message: string): Promise<PromoResult> {
    const a = await admin()
    if ('error' in a) return { ok: false, error: a.error }
    const v = validatePromotion(title, message)
    if (!v.ok) return { ok: false, error: v.error }

    const supabase = await createClient()
    const since = new Date(Date.now() - DUPLICATE_WINDOW_MS).toISOString()
    const { data: past, error: pastError } = await (supabase as unknown as {
        from(t: string): {
            select(c: string): {
                eq(c: string, v: string): { gte(c: string, v: string): PromiseLike<{ data: { created_at: string; after: unknown }[] | null; error: { message: string } | null }> }
            }
        }
    })
        .from('admin_audit_log')
        .select('created_at, after')
        .eq('action', 'reach.promotion.send')
        .gte('created_at', since)
    // Fail closed: if the guard cannot be checked, do not blast everyone.
    if (pastError) return { ok: false, error: 'Could not check recent sends. Try again in a moment.' }
    if (isDuplicatePromotion(past ?? [], v.title, v.message, Date.now())) {
        return { ok: false, error: 'This exact message was already sent in the last 10 minutes.' }
    }

    let ids: string[]
    try {
        ids = await getReachRecipientIds()
    } catch (e) {
        console.error('[reach-promotions] recipient lookup failed', e)
        return { ok: false, error: 'Could not work out who to send to. Nothing was sent.' }
    }
    if (ids.length === 0) return { ok: false, error: 'Nobody to send to.' }

    const out = await sendPushToUsers(ids, { title: v.title, body: v.message, channelId: 'promotions', app: 'reach' })
    // A failed lookup means nobody was sent to: report it, and write no audit row so a retry is not blocked.
    if (out.failed) return { ok: false, error: 'The send failed before it went out. Nothing was sent; try again.' }
    await recordAudit({
        actor: { id: a.user.id, email: a.user.email },
        action: 'reach.promotion.send',
        summary: `Queued Reach promotion "${v.title}" for ${ids.length} people`,
        after: { title: v.title, message: v.message, recipients: ids.length },
        ip: clientIp(await headers()),
    })
    console.info(`[reach-promotions] by=${a.user.id} recipients=${ids.length}`)
    return { ok: true, message: `Queued for ${ids.length} ${ids.length === 1 ? 'person' : 'people'}.` }
}
