// Pure half of "Reach promotions": who a promotion reaches, input limits, and the duplicate-send
// guard. No I/O, so it is tested under bare `node --test` (promo-logic.test.ts).

export const TITLE_MAX = 65
export const MESSAGE_MAX = 240
/** A second "everyone" send of the identical text inside this window is refused. */
export const DUPLICATE_WINDOW_MS = 10 * 60_000

export type ReachTokenRow = { user_id: string; expo_push_token: string; app: string | null }

/**
 * Distinct users a Reach promotion reaches: they hold a token labelled 'reach' and have not
 * turned off News and offers. Mirrors `selectRecipients` (@mcloud/merchant push-logic), which
 * does the same filter per token inside `sendPushToUsers`, but counts people, not devices.
 */
export function reachRecipientIds(rows: readonly ReachTokenRow[], optedOut: ReadonlySet<string>): string[] {
    const ids = new Set<string>()
    for (const r of rows) {
        if (r.app === 'reach' && r.expo_push_token && !optedOut.has(r.user_id)) ids.add(r.user_id)
    }
    return [...ids]
}

export type PromotionInput = { ok: true; title: string; message: string } | { ok: false; error: string }

export function validatePromotion(title: unknown, message: unknown): PromotionInput {
    const t = typeof title === 'string' ? title.trim() : ''
    const m = typeof message === 'string' ? message.trim() : ''
    if (!t) return { ok: false, error: 'Title is required' }
    if (!m) return { ok: false, error: 'Message is required' }
    if (t.length > TITLE_MAX) return { ok: false, error: `Title must be at most ${TITLE_MAX} characters` }
    if (m.length > MESSAGE_MAX) return { ok: false, error: `Message must be at most ${MESSAGE_MAX} characters` }
    return { ok: true, title: t, message: m }
}

export type PastSend = { created_at: string; after: unknown }

/** True when an earlier `reach.promotion.send` audit row has the same title and message and is recent. */
export function isDuplicatePromotion(past: readonly PastSend[], title: string, message: string, now: number): boolean {
    return past.some((p) => {
        const at = Date.parse(p.created_at)
        if (Number.isNaN(at) || now - at > DUPLICATE_WINDOW_MS) return false
        const a = p.after as { title?: unknown; message?: unknown } | null
        return a?.title === title && a?.message === message
    })
}
