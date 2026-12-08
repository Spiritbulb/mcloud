// Applying an order change to the page's list, and what the toast says. Pure; the hook (use-order-changes.ts)
// saves and offers Undo.
import { tabOf, type OrderChange, type StageFacts } from './order-logic'

type Changeable = { id: string; status: string; fulfillment_status: string | null }
type Change = Pick<OrderChange, 'field' | 'value'>

/** The list with one order changed, and the change that undoes it (null when nothing changed). */
export function applyChange<T extends Changeable>(orders: T[], id: string, change: Change): { orders: T[]; previous: Change | null } {
    const order = orders.find((o) => o.id === id)
    // setOrderStatus cannot write null; unfulfilled reads the same.
    const current = order ? (order[change.field] ?? 'unfulfilled') : null
    if (!order || current === change.value) return { orders, previous: null }
    return {
        orders: orders.map((o) => (o.id === id ? { ...o, [change.field]: change.value } : o)),
        previous: { field: change.field, value: current! },
    }
}

const STATE_WORDS: Record<string, string> = {
    'status:paid': 'paid',
    'status:pending': 'waiting for payment',
    'status:refunded': 'refunded',
    'status:cancelled': 'cancelled',
    'fulfillment_status:fulfilled': 'delivered',
    'fulfillment_status:partially_fulfilled': 'partly delivered',
    'fulfillment_status:unfulfilled': 'not delivered',
}

/** "#1042 marked delivered." */
export function doneMessage(orderNumber: string, change: OrderChange): string {
    return `#${orderNumber} marked ${STATE_WORDS[`${change.field}:${change.value}`] ?? change.label.toLowerCase()}.`
}

/**
 * To do's own list after a change: an order that now needs a step joins it (once). Without this, an order sent
 * back to To do from Done or All lives only in that paged list and drops off To do when the tab changes.
 */
export function promoteToTodo<T extends StageFacts & { id: string }>(todo: T[], changed: T, now: number): T[] {
    if (tabOf(changed, now) !== 'todo' || todo.some((o) => o.id === changed.id)) return todo
    return [...todo, changed]
}
