// Pure helpers for sending through Expo's push API (https://docs.expo.dev/push-notifications/sending-notifications/).
// The fetching lives in ./send-push.ts; everything here is unit-tested in push-logic.test.ts.

export type PushMessage = { to: string; title: string; body: string; data: Record<string, unknown>; channelId?: string }

/** Expo accepts at most 100 messages per request. */
export const EXPO_BATCH_SIZE = 100

export function chunk<T>(items: readonly T[], size: number): T[][] {
    const out: T[][] = []
    for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
    return out
}

type ExpoError = { code?: string; message?: string; details?: unknown }

/**
 * device_push_tokens holds tokens from more than one app (the merchant app and Reach are separate
 * Expo projects), and Expo rejects a whole request whose tokens span projects with
 * PUSH_TOO_MANY_EXPERIENCE_IDS, listing which tokens belong to which project. Returns the batch
 * regrouped one request per project, or null when the response is not that error.
 */
export function splitByProject(batch: readonly PushMessage[], response: unknown): PushMessage[][] | null {
    const errors = (response as { errors?: ExpoError[] } | null)?.errors
    const mixed = Array.isArray(errors) ? errors.find((e) => e?.code === 'PUSH_TOO_MANY_EXPERIENCE_IDS') : undefined
    const details = mixed?.details
    if (!details || typeof details !== 'object') return null

    const groups: PushMessage[][] = []
    const placed = new Set<string>()
    for (const tokens of Object.values(details as Record<string, unknown>)) {
        if (!Array.isArray(tokens)) continue
        const wanted = new Set(tokens.filter((t): t is string => typeof t === 'string'))
        const group = batch.filter((m) => wanted.has(m.to) && !placed.has(m.to))
        group.forEach((m) => placed.add(m.to))
        if (group.length) groups.push(group)
    }
    // Anything Expo did not list goes on its own, so no message is dropped by the regrouping.
    for (const m of batch) if (!placed.has(m.to)) groups.push([m])
    return groups.length ? groups : null
}

export type PushFailure = { token: string | null; error: string; message: string }

/**
 * Reads Expo's response to one request and returns what went wrong: a request-level failure
 * (bad status, `errors`, unreadable body) as one entry with a null token, or one entry per
 * message whose ticket is not 'ok' (e.g. DeviceNotRegistered, InvalidCredentials when the
 * project has no FCM/APNs key). An 'ok' ticket only means Expo queued it, not that it arrived.
 */
export function pushFailures(batch: readonly PushMessage[], httpOk: boolean, response: unknown): PushFailure[] {
    const body = response as { data?: unknown; errors?: ExpoError[] } | null
    if (!httpOk || !Array.isArray(body?.data)) {
        const first = Array.isArray(body?.errors) ? body.errors[0] : undefined
        return [{ token: null, error: first?.code ?? 'REQUEST_FAILED', message: first?.message ?? 'Expo did not return tickets' }]
    }
    const failures: PushFailure[] = []
    body.data.forEach((ticket: { status?: string; message?: string; details?: { error?: string } }, i: number) => {
        if (ticket?.status === 'ok') return
        failures.push({
            token: batch[i]?.to ?? null,
            error: ticket?.details?.error ?? 'UNKNOWN',
            message: ticket?.message ?? '',
        })
    })
    return failures
}

export type TokenRow = { user_id: string; expo_push_token: string; app: string | null }

/**
 * Picks the (deduped) tokens a push goes to. Without `opts.app` every token qualifies (orders,
 * payouts). With `app: 'reach'` only tokens labelled 'reach' qualify, and not those of users in
 * `optedOut`; unlabelled tokens (merchant app, old Reach builds) never get Reach promotions.
 */
export function selectRecipients(rows: readonly TokenRow[], opts: { app?: 'reach'; optedOut: Set<string> }): string[] {
    const picked = rows.filter((r) => r.expo_push_token && (!opts.app || (r.app === opts.app && !opts.optedOut.has(r.user_id))))
    return [...new Set(picked.map((r) => r.expo_push_token))]
}
