// Quantity and stock rules for checkout (owner's decisions, 2026-12-05). Stock is per product, as the
// store pages show it: inventory_quantity minus the orders still holding some (seats.ts).
import { computeSeats } from './seats'

/** The most of one item a single cart line may hold. */
export const MAX_LINE_QUANTITY = 100

/** A whole quantity of at least 1, or null when it is over the cap (or not a finite number above it). */
export function lineQuantity(raw: unknown): number | null {
    const n = Number(raw)
    if (n === Infinity || n > MAX_LINE_QUANTITY) return null
    return Math.max(1, Math.floor(Number.isFinite(n) ? n : 0))
}

export interface StockProduct {
    id: string
    name: string
    track_inventory: boolean | null
    inventory_quantity: number | null
}

/** The first product the cart wants more of than is left, or null when everything fits. */
export function stockShortfall(
    products: readonly StockProduct[],
    lines: readonly { productId: string; quantity: number }[],
    taken: ReadonlyMap<string, number>,
): { productId: string; name: string; left: number } | null {
    const wanted = new Map<string, number>()
    for (const l of lines) wanted.set(l.productId, (wanted.get(l.productId) ?? 0) + l.quantity)
    for (const p of products) {
        const want = wanted.get(p.id)
        if (!want) continue
        const seats = computeSeats({ trackInventory: p.track_inventory, capacity: p.inventory_quantity, taken: taken.get(p.id) ?? 0 })
        if (seats.seatsLeft !== null && want > seats.seatsLeft) return { productId: p.id, name: p.name, left: seats.seatsLeft }
    }
    return null
}
