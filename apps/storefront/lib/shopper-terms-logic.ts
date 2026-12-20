// The shopper terms a Reach identity accepts once before using their account in any store. Pure;
// lib/shopper-terms.ts reads and writes the record (migrations/20261218c_shopper_terms_acceptances.sql).

/** Bump when the terms text changes: every shopper is asked again on their next sign-in. */
export const SHOPPER_TERMS_VERSION = '2026-12-18'

export function hasAcceptedTerms(
    row: { terms_version: string } | null,
    version: string = SHOPPER_TERMS_VERSION,
): boolean {
    return row?.terms_version === version
}

/** The record to save, from the verified session only. */
export function acceptanceRow(
    s: { userId: string; email: string },
    storeId: string,
    version: string = SHOPPER_TERMS_VERSION,
): { user_id: string; email: string; terms_version: string; store_id: string } {
    return { user_id: s.userId, email: s.email.toLowerCase(), terms_version: version, store_id: storeId }
}

/**
 * Decide from a read of the terms record. A failed read throws: treating it as "not accepted" would
 * show the consent step again to shoppers who already accepted and lock them out of checkout.
 */
export function acceptedFromRead(r: { data: { terms_version: string } | null; error: { message: string } | null }): boolean {
    if (r.error) throw new Error(`could not read shopper terms acceptance: ${r.error.message}`)
    return hasAcceptedTerms(r.data)
}
