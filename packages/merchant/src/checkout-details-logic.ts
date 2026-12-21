// Who an order is for and where it goes: the shopper's full name and optional delivery details
// (building, landmark), typed at checkout. Also how a cart line's name is shown. Pure.
//
// The details are stored on orders.shipping_address as { name, area, address }, the same keys
// Reach orders use (area = the delivery location's name), so both read the same way.

export const NAME_MAX = 100
export const DETAILS_MAX = 300

export type CheckoutDetails = { name: string | null; address: string | null }

function clean(v: unknown, max: number): string | null {
    if (typeof v !== 'string') return null
    const s = v.replace(/\s+/g, ' ').trim()
    return s ? s.slice(0, max) : null
}

/** The name and delivery details from a checkout body; anything missing or not text is null. */
export function parseCheckoutDetails(raw: { name?: unknown; address?: unknown } | undefined): CheckoutDetails {
    return { name: clean(raw?.name, NAME_MAX), address: clean(raw?.address, DETAILS_MAX) }
}

/** What checkout requires before it sends anything: a name. Null when the details are fine. */
export function checkoutDetailsError(details: { name: string }): string | null {
    return details.name.trim() ? null : 'Enter your full name'
}

/** orders.shipping_address for a checkout, or null when there is nothing to store. */
export function shippingAddressFor(details: CheckoutDetails, area: string | null): Record<string, string> | null {
    const out: Record<string, string> = {}
    if (details.name) out.name = details.name
    if (area) out.area = area
    if (details.address) out.address = details.address
    return Object.keys(out).length ? out : null
}

/** The parts of a stored shipping_address the merchant's order screen shows; null when there are none. */
export function deliverTo(shippingAddress: unknown): { name: string | null; area: string | null; address: string | null } | null {
    if (!shippingAddress || typeof shippingAddress !== 'object' || Array.isArray(shippingAddress)) return null
    const a = shippingAddress as Record<string, unknown>
    const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
    const out = { name: str(a.name), area: str(a.area), address: str(a.address) }
    return out.name || out.area || out.address ? out : null
}

/** A full name split for customers.first_name / last_name: the first word, then the rest. */
export function nameParts(full: string): { first_name: string; last_name: string } {
    const [first = '', ...rest] = full.trim().split(/\s+/)
    return { first_name: first, last_name: rest.join(' ') }
}

/** A cart line's name: products without options were added as "Name - Default"; drop that suffix. */
export function cartLineName(name: string): string {
    return name.replace(/\s+-\s+Default$/i, '')
}

/** The name a cart line is added under: the product, plus the option only when it is a real one. */
export function cartLineLabel(productName: string, variantName: string | null | undefined): string {
    const v = variantName?.trim()
    return v && v.toLowerCase() !== 'default' ? `${productName} - ${v}` : productName
}
