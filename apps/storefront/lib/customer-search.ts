// The merchant's customer search as a PostgREST `or` filter over name, email and phone.
// Only characters that occur in names, emails and phone numbers are kept, so the search can't
// add filter clauses (`,` `(` `)`), quote tricks, or ilike wildcards (`%` `_` `*`).

const KEEP = /[^\p{L}\p{N} @.+'-]/gu

export function customerSearchFilter(q: string): string | null {
    const term = q.replace(KEEP, '').trim().slice(0, 100)
    if (!term) return null
    return ['first_name', 'last_name', 'email', 'phone'].map((c) => `${c}.ilike.%${term}%`).join(',')
}
