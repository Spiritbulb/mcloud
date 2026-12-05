// Where PayPal's return (capture) route sends the buyer. The pages live on the store, not on web: web
// has no /cart, and /orders/<n> there is a signed-in merchant path. The platform URL is used even for
// custom-domain stores, because the storefront proxy forwards it (path and query kept) to the domain
// while the domain is served, and serves it itself when not.
import { storefrontUrl } from '@mcloud/merchant/storefront-url'

export type PaypalOutcome = { ok: true; orderNumber: string } | { ok: false; reason: string }

export function paypalReturnUrl(slug: string | null | undefined, outcome: PaypalOutcome, appUrl: string): string {
    if (!slug) {
        // The order (so the store) is unknown: the platform home is all there is.
        return `${appUrl.replace(/\/+$/, '')}/?payment=error&reason=${encodeURIComponent(outcome.ok ? 'unknown_order' : outcome.reason)}`
    }
    const base = storefrontUrl(slug, null)
    if (outcome.ok) return `${base}/orders/${encodeURIComponent(outcome.orderNumber)}?payment=success`
    return `${base}/cart?payment=error&reason=${encodeURIComponent(outcome.reason)}`
}

export function paypalCancelUrl(slug: string): string {
    return `${storefrontUrl(slug, null)}/cart?payment=cancelled`
}
