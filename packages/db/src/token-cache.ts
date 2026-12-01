// A short-lived, per-instance memory of tokens that were already verified, so a burst of requests
// with the same bearer token asks the auth server once. Keys are SHA-256 hashes (raw tokens are never
// held), and an entry never outlives its token's own `exp`.
import { createHash } from 'node:crypto'

const MAX_ENTRIES = 5000

/** The token's unverified payload, or null when it isn't a readable JWT. Use only for routing and expiry. */
export function peekJwt(token: string): { iss?: unknown; exp?: unknown } | null {
    try {
        const part = token.split('.')[1]
        if (!part) return null
        const json = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))
        return json && typeof json === 'object' ? json : null
    } catch {
        return null
    }
}

export function createTokenCache<T>(ttlMs: number) {
    const entries = new Map<string, { value: T; expiresAt: number }>()
    const keyOf = (token: string) => createHash('sha256').update(token).digest('base64url')

    return {
        get(token: string, now = Date.now()): T | undefined {
            const key = keyOf(token)
            const hit = entries.get(key)
            if (!hit) return undefined
            if (hit.expiresAt <= now) {
                entries.delete(key)
                return undefined
            }
            return hit.value
        },

        set(token: string, value: T, now = Date.now()): void {
            const exp = peekJwt(token)?.exp
            const tokenEnd = typeof exp === 'number' ? exp * 1000 : now + ttlMs
            const expiresAt = Math.min(now + ttlMs, tokenEnd)
            if (expiresAt <= now) return
            // Maps keep insertion order: drop the oldest when full.
            if (entries.size >= MAX_ENTRIES) entries.delete(entries.keys().next().value as string)
            entries.set(keyOf(token), { value, expiresAt })
        },

        get size() {
            return entries.size
        },
    }
}
