'use client'
// Changing an order from the Orders page: the row changes at once, the change is saved, and a toast offers Undo
// (which saves the old value back). A failed save puts the row back and says so.
import { useCallback, useRef, useState } from 'react'
import { toast } from '@mcloud/ui/kit/toast'
import { confirmPayment, getOrder, rejectCode, setOrderStatus } from '@/lib/admin/order-actions'
import { applyChange, doneMessage } from './order-changes-logic'
import { shortOrderNumber, type OrderChange } from './order-logic'

type Changeable = { id: string; order_number: string; status: string; fulfillment_status: string | null }
type Change = Pick<OrderChange, 'field' | 'value'>
/** Applies a list transform to every list the page holds. */
export type UpdateOrders = (fn: <T extends Changeable>(orders: T[]) => T[]) => void

const UNDO_MS = 6000

/** Fired on window after an order change is saved, so the shell's Orders badge can recount. */
export const ORDERS_CHANGED = 'reach:orders-changed'

/** `changed` hears the order as it is after each change or revert, e.g. to add it to To do. */
export function useOrderChanges<O extends Changeable>(storeId: string, update: UpdateOrders, changed?: (order: O) => void) {
    const [pending, setPending] = useState<Record<string, true>>({})
    const busy = useRef(new Set<string>())

    const save = useCallback(async (order: O, change: Change, revertTo: Change) => {
        busy.current.add(order.id)
        setPending((p) => ({ ...p, [order.id]: true }))
        update((list) => applyChange(list, order.id, change).orders)
        changed?.(applyChange([order], order.id, change).orders[0])
        const res = await setOrderStatus(storeId, order.id, change.field, change.value)
        busy.current.delete(order.id)
        setPending((p) => { const next = { ...p }; delete next[order.id]; return next })
        if (!res.ok) {
            update((list) => applyChange(list, order.id, revertTo).orders)
            changed?.(applyChange([order], order.id, revertTo).orders[0])
            toast.error(`Couldn't update #${shortOrderNumber(order.order_number)}. Try again.`)
        } else window.dispatchEvent(new Event(ORDERS_CHANGED))
        return res.ok
    }, [storeId, update, changed])

    const change = useCallback(async (order: O, c: OrderChange) => {
        if (busy.current.has(order.id)) return
        const { previous } = applyChange([order], order.id, c)
        if (!previous) return
        if (!(await save(order, c, previous))) return
        toast(doneMessage(shortOrderNumber(order.order_number), c), {
            duration: UNDO_MS,
            action: { label: 'Undo', onClick: () => { if (!busy.current.has(order.id)) void save(order, previous, c) } },
        })
    }, [save])

    /** After a failed step, load the order again, so a row that went stale (paid by STK meanwhile) stops offering it. */
    const refresh = useCallback(async (order: O) => {
        const res = await getOrder(storeId, order.order_number)
        if (!res.ok || !res.order) return
        const fresh = res.order
        update((list) => list.map((o) => (o.id === order.id ? { ...o, ...fresh } : o)))
    }, [storeId, update])

    /** Runs one payment step on an order, holding its row busy; false (with a toast) when it fails. */
    const step = useCallback(async (
        order: O,
        run: () => Promise<{ ok: true } | { ok: false; error: string }>,
        after: <T extends Changeable>(list: T[]) => T[],
    ) => {
        if (busy.current.has(order.id)) {
            toast(`#${shortOrderNumber(order.order_number)} is still saving. Try again in a moment.`)
            return false
        }
        busy.current.add(order.id)
        setPending((p) => ({ ...p, [order.id]: true }))
        const res = await run()
        busy.current.delete(order.id)
        setPending((p) => { const next = { ...p }; delete next[order.id]; return next })
        if (!res.ok) {
            toast.error(res.error)
            void refresh(order)
            return false
        }
        update(after)
        window.dispatchEvent(new Event(ORDERS_CHANGED))
        return true
    }, [update, refresh])

    /** The store owner says the money arrived. No Undo: it is recorded as their confirmation. */
    const confirmPaid = useCallback(async (order: O) => {
        const ok = await step(order, () => confirmPayment(storeId, order.id), (list) => applyChange(list, order.id, { field: 'status', value: 'paid' }).orders)
        if (ok) {
            changed?.(applyChange([order], order.id, { field: 'status', value: 'paid' }).orders[0])
            toast(`#${shortOrderNumber(order.order_number)} marked paid`)
        }
        return ok
    }, [step, storeId, changed])

    /** The store owner couldn't find the shopper's code: it is cleared so the shopper can send it again. */
    const rejectShopperCode = useCallback(async (order: O) => {
        // Kept in the row so the detail can name the rejected code without a reload.
        const code = (order as { mpesa_code?: string | null }).mpesa_code
        const withCode = (prior: unknown) => [...(Array.isArray(prior) ? prior : []), ...(code ? [code] : [])]
        const ok = await step(order, () => rejectCode(storeId, order.id), (list) =>
            list.map((o) => (o.id === order.id
                ? { ...o, mpesa_code: null, payment_status: 'code_rejected', rejected_codes: withCode((o as { rejected_codes?: unknown }).rejected_codes) }
                : o)))
        if (ok) toast('Code cleared. The customer can send it again.')
        return ok
    }, [step, storeId])

    return { pending, change, confirmPaid, rejectShopperCode }
}
