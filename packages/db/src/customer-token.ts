// Verify a shopper's Supabase access token sent as a bearer header (the Reach mobile app), the
// way customer-server.ts does with storefront cookies. The publishable-key client asks Supabase
// Auth to check the token, so a forged or expired one comes back as null.
import { createClient } from '@supabase/supabase-js'
import { createTokenCache, peekJwt } from './token-cache'

export interface VerifiedCustomer {
    /** Supabase Auth user id. */
    id: string
    email: string
    emailConfirmed: boolean
}

// The app sends several requests per screen with the same token; Supabase Auth is asked once per
// token every few minutes per server instance. A signed-out token can keep working on an instance
// that already verified it until this runs out (as with the WorkOS mobile session cache).
const verified = createTokenCache<VerifiedCustomer>(3 * 60 * 1000)

/**
 * Whether the bearer token says it was issued by our Supabase Auth. Unverified: it only picks which
 * verifier to use, and verifyCustomerToken still checks it.
 */
export function isCustomerToken(token: string): boolean {
    const iss = peekJwt(token)?.iss
    const base = process.env.NEXT_PUBLIC_SUPABASE_URL
    return typeof iss === 'string' && !!base && iss.startsWith(`${base.replace(/\/$/, '')}/auth/v1`)
}

export async function verifyCustomerToken(token: string): Promise<VerifiedCustomer | null> {
    if (!token) return null
    const cached = verified.get(token)
    if (cached) return cached
    const supabase = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
        { auth: { persistSession: false, autoRefreshToken: false } },
    )
    const { data, error } = await supabase.auth.getUser(token)
    const user = data?.user
    if (error || !user?.email) return null
    const customer = { id: user.id, email: user.email.toLowerCase(), emailConfirmed: !!user.email_confirmed_at }
    // Only confirmed: someone who confirms their email next must not keep getting "confirm first".
    if (customer.emailConfirmed) verified.set(token, customer)
    return customer
}
