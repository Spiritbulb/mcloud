// Reads and records a shopper identity's acceptance of the Reach shopper terms
// (migrations/20261218c_shopper_terms_acceptances.sql). Service role; callers are getStoreCustomer,
// the auth `me` route and the auth `terms` route. Identity always comes from the verified session.
import { createClient } from '@mcloud/db/server'
import { acceptanceRow, acceptedFromRead } from './shopper-terms-logic'

export async function shopperHasAcceptedTerms(userId: string): Promise<boolean> {
    const admin = await createClient()
    const { data, error } = await admin
        .from('shopper_terms_acceptances')
        .select('terms_version')
        .eq('user_id', userId)
        .maybeSingle()
    if (error) console.error('[shopper-terms] read failed', error.message)
    // Throws on a failed read: the caller answers 5xx instead of asking an accepted shopper again.
    return acceptedFromRead({ data, error })
}

/** Saves acceptance of the current terms. Idempotent: a repeat (double click, second tab) is a no-op update. */
export async function recordShopperTerms(
    session: { userId: string; email: string },
    storeId: string,
): Promise<boolean> {
    const admin = await createClient()
    const { error } = await admin
        .from('shopper_terms_acceptances')
        .upsert({ ...acceptanceRow(session, storeId), accepted_at: new Date().toISOString() }, { onConflict: 'user_id' })
    return !error
}
