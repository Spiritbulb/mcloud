// Pure rules for the Reach-only profile (reach_profiles). Kept apart from the routes so they are testable.

export type ReachProfileInput =
    | { ok: true; name?: string | null; avatarUrl?: string | null; marketingOptOut?: boolean }
    | { ok: false; error: string }

export const REACH_NAME_MAX = 60

/** PATCH reach/me/profile body. Fields left out are left alone; `avatarPrefix` is the project's public avatars bucket URL. */
/** `avatarPrefixes`: the only places an accepted photo URL may start with (empty ones are ignored). */
export function validateReachProfile(body: unknown, avatarPrefixes: string | string[]): ReachProfileInput {
    const prefixes = (Array.isArray(avatarPrefixes) ? avatarPrefixes : [avatarPrefixes]).filter(Boolean)
    if (!body || typeof body !== 'object') return { ok: false, error: 'Invalid JSON body' }
    const b = body as { name?: unknown; avatarUrl?: unknown; marketingOptOut?: unknown }
    const out: { ok: true; name?: string | null; avatarUrl?: string | null; marketingOptOut?: boolean } = { ok: true }
    if (b.name !== undefined) {
        if (typeof b.name !== 'string') return { ok: false, error: 'Enter a valid name' }
        const name = b.name.trim()
        if (name.length > REACH_NAME_MAX) return { ok: false, error: `Name must be ${REACH_NAME_MAX} characters or fewer` }
        out.name = name || null
    }
    if (b.avatarUrl !== undefined) {
        if (b.avatarUrl === null) out.avatarUrl = null
        else if (typeof b.avatarUrl === 'string' && prefixes.some((p) => (b.avatarUrl as string).startsWith(p))) out.avatarUrl = b.avatarUrl
        else return { ok: false, error: 'Invalid photo' }
    }
    if (b.marketingOptOut !== undefined) {
        if (typeof b.marketingOptOut !== 'boolean') return { ok: false, error: 'Invalid marketing preference' }
        out.marketingOptOut = b.marketingOptOut
    }
    return out
}
