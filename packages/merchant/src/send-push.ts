// Sends a push notification to every registered device for a set of users, through Expo's push API.
// Best effort: it never throws, so a failed push cannot fail the request that triggered it (an
// order, a payout). Failures are logged with the token and Expo's error code instead.
import { createClient } from '@mcloud/db/server'
import { chunk, EXPO_BATCH_SIZE, pushFailures, selectRecipients, splitByProject, type PushMessage } from './push-logic'

export type PushPayload = {
    title: string
    body: string
    data?: Record<string, unknown>
    /**
     * Android notification channel; the Reach app has 'default' (orders, payouts, decisions) and
     * 'promotions' (feature news, offers; users can mute it alone). Omit for 'default'. A channel
     * the phone doesn't have drops the push, so only use ids the app creates.
     */
    channelId?: 'default' | 'promotions'
}

export type SendPushPayload = PushPayload & {
    /** 'reach' with channelId 'promotions': only Reach-labelled tokens of users who haven't opted out of News and offers. */
    app?: 'reach'
}

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send'

async function post(batch: PushMessage[]): Promise<{ ok: boolean; json: unknown }> {
    const res = await fetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(batch),
    })
    return { ok: res.ok, json: await res.json().catch(() => null) }
}

async function sendBatch(batch: PushMessage[]): Promise<void> {
    try {
        let results = [{ batch, ...(await post(batch)) }]
        // Tokens from different apps (Expo projects) can't share a request: resend one per project.
        const groups = results[0].ok ? null : splitByProject(batch, results[0].json)
        if (groups) results = await Promise.all(groups.map(async (g) => ({ batch: g, ...(await post(g)) })))

        for (const r of results) {
            for (const f of pushFailures(r.batch, r.ok, r.json)) {
                console.error('[push] not delivered', f.token ?? `(request of ${r.batch.length})`, f.error, f.message)
            }
        }
    } catch (e) {
        console.error('[push] send threw', e)
    }
}

export async function sendPushToUsers(userIds: string[], payload: SendPushPayload): Promise<void> {
    if (!userIds.length) return
    try {
        const supabase = await createClient()
        const { data: rows, error } = await supabase
            .from('device_push_tokens')
            .select('user_id, expo_push_token, app')
            .in('user_id', userIds)
        if (error) {
            console.error('[push] token lookup failed', error.message)
            return
        }

        const reachPromo = payload.channelId === 'promotions' && payload.app === 'reach'
        const optedOut = new Set<string>()
        if (reachPromo) {
            const { data: profiles, error: profileError } = await supabase
                .from('reach_profiles')
                .select('user_id')
                .in('user_id', userIds)
                .eq('marketing_push_opt_out', true)
            if (profileError) {
                // Don't send marketing we can't confirm is wanted.
                console.error('[push] opt-out lookup failed', profileError.message)
                return
            }
            for (const p of profiles ?? []) optedOut.add(p.user_id)
        }

        const tokens = selectRecipients(rows ?? [], { app: reachPromo ? 'reach' : undefined, optedOut })
        const messages: PushMessage[] = tokens.map((to) => ({
            to,
            title: payload.title,
            body: payload.body,
            data: payload.data ?? {},
            ...(payload.channelId ? { channelId: payload.channelId } : {}),
        }))
        for (const batch of chunk(messages, EXPO_BATCH_SIZE)) await sendBatch(batch)
    } catch (e) {
        console.error('[push] send threw', e)
    }
}
