// Sends a push notification to every registered device for a set of users, through Expo's push API.
// Best effort: it never throws, so a failed push cannot fail the request that triggered it (an
// order, a payout). Failures are logged with the token and Expo's error code instead.
import { createClient } from '@mcloud/db/server'
import { chunk, EXPO_BATCH_SIZE, pushFailures, splitByProject, type PushMessage } from './push-logic'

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

export async function sendPushToUsers(userIds: string[], payload: PushPayload): Promise<void> {
    if (!userIds.length) return
    try {
        const supabase = await createClient()
        const { data: rows, error } = await supabase
            .from('device_push_tokens')
            .select('expo_push_token')
            .in('user_id', userIds)
        if (error) {
            console.error('[push] token lookup failed', error.message)
            return
        }

        const tokens = [...new Set((rows ?? []).map((r) => r.expo_push_token).filter(Boolean))]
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
