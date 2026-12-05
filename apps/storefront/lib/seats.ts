// Seat availability for products that track inventory (events, limited runs, any capped item).
// Checkout does not decrement inventory_quantity, so availability is computed as
// capacity minus bookings that still hold a seat. Checkout enforces it (lib/checkout-stock.ts).

/** Orders in these states no longer hold a seat. Everything else (pending, paid, fulfilled) does. */
export const UNCOUNTED_ORDER_STATUSES: readonly string[] = ['cancelled', 'refunded']

export interface SeatInput {
    trackInventory: boolean | null | undefined
    capacity: number | null | undefined
    taken: number
}

export interface Seats {
    trackInventory: boolean
    capacity: number | null
    taken: number
    seatsLeft: number | null
}

export function computeSeats(input: SeatInput): Seats {
    // A missing flag means tracked, matching packages/themes/src/stock-logic.ts.
    const trackInventory = input.trackInventory !== false
    if (!trackInventory) {
        return { trackInventory: false, capacity: null, taken: input.taken, seatsLeft: null }
    }
    const capacity = Math.max(0, input.capacity ?? 0)
    return {
        trackInventory: true,
        capacity,
        taken: input.taken,
        seatsLeft: Math.max(0, capacity - input.taken),
    }
}

/** How long an unpaid order holds stock (owner's decision, 2026-12-05): time to confirm an M-Pesa code by hand. */
export const PENDING_HOLD_HOURS = 24

export interface OrderRef {
    status: string
    source: string | null
    /** Without it a pending order is assumed recent, so it holds. */
    created_at?: string | null
}

/**
 * Does this order take a seat that inventory_quantity does not already reflect?
 * inventory_quantity is decremented in exactly one place: reach_settle_payment, when a
 * source='reach' order is paid. Those orders are already netted out of the stored number;
 * every other order (and any pending order) still has to be subtracted from it.
 */
export function holdsUndecrementedSeat(order: OrderRef, now: Date = new Date()): boolean {
    if (UNCOUNTED_ORDER_STATUSES.includes(order.status)) return false
    if (order.status === 'pending' && order.created_at) {
        const age = now.getTime() - Date.parse(order.created_at)
        if (age > PENDING_HOLD_HOURS * 3_600_000) return false
    }
    if (order.source === 'reach' && order.status !== 'pending') return false
    return true
}

export function countTaken(items: { quantity: number | null; order: OrderRef }[], now: Date = new Date()): number {
    return items.reduce((sum, i) => sum + (holdsUndecrementedSeat(i.order, now) ? (i.quantity ?? 0) : 0), 0)
}
