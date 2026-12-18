// Pure helpers for customer-auth.ts.

/**
 * Escape a value for use as an exact (case-insensitive) ILIKE pattern: `\`, `%` and `_` are
 * LIKE wildcards, so `a_b@x.co` must not match `axb@x.co`.
 */
export function exactIlike(value: string): string {
    return value.replace(/[\\%_]/g, '\\$&')
}
