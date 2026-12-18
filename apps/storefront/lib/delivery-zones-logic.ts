// Pure rules for delivery zones, shared by the cart, checkout and the merchant's logistics form.
// Kept free of imports so the theme package (which reaches into this app by relative path)
// and the tests can use it as-is.

export type ZoneLike = { id: string; available?: boolean | null }

/**
 * The zone to preselect at checkout: only when there is exactly one available zone, so there is
 * nothing to choose between. With several, the shopper must pick. Defaulting to the first one
 * (alphabetical) quietly charged people for an area they never selected.
 */
export function initialZoneId(zones: readonly ZoneLike[]): string | null {
    const available = zones.filter((z) => z.available)
    return available.length === 1 ? available[0].id : null
}

/**
 * What the cart's shipping row says. The shopper picks the location on the cart: once picked,
 * its rate (formatted by the caller). Until then a store with zones must not claim "Free". With
 * no zones nothing is charged, which is the one case where "Free" is true.
 */
export function cartShippingLabel(hasDeliveryZones: boolean | undefined, rateLabel?: string | null): string {
    if (rateLabel) return rateLabel
    return hasDeliveryZones ? 'Choose a location' : 'Free'
}

/** Where the cart remembers the chosen location, per store, next to the cart itself. */
export function zoneStorageKey(slug: string): string {
    return `sf-delivery-zone:${slug}`
}

/**
 * The location to use: the remembered one while it is still an available zone, else the
 * preselection rule. A zone switched off or deleted since it was picked is never used.
 */
export function chosenZoneId(zones: readonly ZoneLike[], storedId: string | null): string | null {
    const available = zones.filter((z) => z.available)
    if (available.length === 1) return available[0].id
    return storedId && available.some((z) => z.id === storedId) ? storedId : initialZoneId(zones)
}

/** A merchant's zone as submitted: untrusted, so every field is `unknown`. */
export type ZoneInput = { location_name?: unknown; rate?: unknown; available?: unknown }

/**
 * The first problem with a set of zones, or null. A blank rate used to be stored as null and
 * priced as 0, so a zone saved without a rate silently became free delivery. Free must be
 * chosen on purpose, by entering 0.
 */
export function zoneProblem(zones: readonly ZoneInput[]): string | null {
    for (const z of zones) {
        const name = typeof z.location_name === 'string' ? z.location_name.trim() : ''
        if (!name) return 'Every delivery zone needs a location name.'
        if (z.available === false) continue // a zone that is switched off is never priced
        const rate = z.rate
        const blank = rate === null || rate === undefined || (typeof rate === 'string' && rate.trim() === '')
        const n = typeof rate === 'number' ? rate : Number(rate)
        if (blank || !Number.isFinite(n) || n < 0) {
            return `Set a rate for ${name}. Enter 0 if delivery there is free.`
        }
    }
    return null
}

/**
 * Whether the cart must wait for a location before checkout: only when there is an available one to
 * pick and none is picked. With every zone switched off the shopper goes on to checkout, which says
 * how to reach the store.
 */
export function cartNeedsZone(zones: readonly ZoneLike[], chosenId: string | null): boolean {
    const available = zones.filter((z) => z.available)
    return available.length > 0 && !available.some((z) => z.id === chosenId)
}
