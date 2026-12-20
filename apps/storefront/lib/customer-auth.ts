// Server-side customer authorization for storefront API routes.
//
// Shoppers sign in with WorkOS on their own environment (`@mcloud/auth/shopper`): Google or an
// emailed code, kept in the host-only `mc-shopper` cookie. We then do all DB work with the
// service-role client. The customer's identity (email) ALWAYS comes from the verified session,
// never from the request body, so a route can't be tricked into acting on another customer by
// passing a different email/customer_id.
import { getShopperSession } from '@mcloud/auth/shopper'
import { createClient } from '@mcloud/db/server'
import { exactIlike } from '@/lib/customer-auth-logic'
import { isUniqueViolation } from '@/lib/orders'
import { shopperHasAcceptedTerms } from '@/lib/shopper-terms'

export interface StoreCustomer {
    /** customers.id for THIS store. */
    id: string
    /** Lowercased. */
    email: string
}

/**
 * Resolve the signed-in shopper's `customers` row for the given store, from the verified shopper
 * session, creating the row if it doesn't exist yet.
 *
 * Rows are provisioned LAZILY here: the first authenticated write (wishlist add, review, account
 * save, checkout) or account-page visit creates the row from the verified email. Idempotent. Pass
 * `{ create: false }` from reads that run on every store page: the shopper's session is shared by
 * every store on the platform host, so creating there would add them to the Customers list of every
 * shop they merely looked at.
 * Returns null when there is no valid session, the session is scoped to another store, or no row
 * and `create` is false.
 *
 * `getShopperSession` may refresh and rewrite the cookie, so call this only from route handlers or
 * server actions, never from a server component.
 */
export async function getStoreCustomer(
    storeId: string,
    { create = true }: { create?: boolean } = {},
): Promise<StoreCustomer | null> {
    const session = await getShopperSession()
    if (!session) return null
    // A custom-domain session is good only for the store it was made for.
    if (session.storeId !== null && session.storeId !== storeId) return null
    // Until this Reach identity accepts the shopper terms it is signed out for every customer action.
    if (!(await shopperHasAcceptedTerms(session.userId))) return null
    const email = session.email.toLowerCase()

    const admin = await createClient()
    // Rows from other writers (Reach, merchant-created customers) may hold a mixed-case email, so
    // match case-insensitively; exactIlike keeps `_` and `%` in the address from acting as wildcards.
    const lookup = async () => {
        const { data } = await admin
            .from('customers')
            .select('id, email')
            .eq('store_id', storeId)
            .ilike('email', exactIlike(email))
            .maybeSingle()
        return data ? { id: data.id, email: (data.email ?? email).toLowerCase() } : null
    }

    const found = await lookup()
    if (found) return found
    if (!create) return null

    // First authenticated visit for this store → provision the row.
    const { data: created, error } = await admin
        .from('customers')
        .insert({ store_id: storeId, email, first_name: '', last_name: '' })
        .select('id, email')
        .single()
    if (created) return { id: created.id, email: (created.email ?? email).toLowerCase() }

    // Checkout and the account page can race on a shopper's first request; the unique index let
    // the other one win, so read its row instead of failing this request.
    if (isUniqueViolation(error)) return lookup()
    return null
}

/** Resolve an active store's id from its slug, or null. */
export async function getActiveStoreId(slug: string): Promise<string | null> {
    const admin = await createClient()
    const { data: store } = await admin
        .from('stores')
        .select('id')
        .eq('slug', slug)
        .eq('is_active', true)
        .single()
    return store?.id ?? null
}

/** The active store whose custom domain is `host`, or null. */
export async function getActiveStoreOnDomain(host: string): Promise<{ id: string; slug: string } | null> {
    if (!host) return null
    const admin = await createClient()
    const { data } = await admin
        .from('stores')
        .select('id, slug')
        .eq('custom_domain', host.toLowerCase())
        .eq('is_active', true)
        .limit(1)
        .maybeSingle()
    return data ? { id: data.id, slug: data.slug } : null
}
