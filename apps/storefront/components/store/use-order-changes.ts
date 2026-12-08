'use client'
// Changing an order from the Orders page: the row changes at once, the change is saved, and a toast offers Undo
// (which saves the old value back). A failed save puts the row back and says so.
import { useCallback, useRef, useState } from 'react'
import { toast } from '@mcloud/ui/kit/toast'
import { setOrderStatus } from '@/lib/admin/order-actions'
import { applyChange, doneMessage } from './order-changes-logic'
import type { OrderChange } from './order-logic'

type Changeable = { id: string; order_number: string; status: string; fulfillment_status: string | null }
type Change = Pick<OrderChange, 'field' | 'value'>
/** Applies a list transform to every list the page holds. */
export type UpdateOrders = (fn: <T extends Changeable>(orders: T[]) => T[]) => void

const UNDO_MS = 6000

export function useOrderChanges(storeId: string, update: UpdateOrders) {
    const [pending, setPending] = useState<Record<string, true>>({})
    const busy = useRef(new Set<string>())

    const save = useCallback(async (order: Changeable, change: Change, revertTo: Change) => {
        busy.current.add(order.id)
        setPending((p) => ({ ...p, [order.id]: true }))
        update((list) => applyChange(list, order.id, change).orders)
        const res = await setOrderStatus(storeId, order.id, change.field, change.value)
        busy.current.delete(order.id)
        setPending((p) => { const next = { ...p }; delete next[order.id]; return next })
        if (!res.ok) {
            update((list) => applyChange(list, order.id, revertTo).orders)
            toast.error(`Couldn't update #${order.order_number}. Try again.`)
        }
        return res.ok
    }, [storeId, update])

    const change = useCallback(async (order: Changeable, c: OrderChange) => {
        if (busy.current.has(order.id)) return
        const { previous } = applyChange([order], order.id, c)
        if (!previous) return
        if (!(await save(order, c, previous))) return
        toast(doneMessage(order.order_number, c), {
            duration: UNDO_MS,
            action: { label: 'Undo', onClick: () => { if (!busy.current.has(order.id)) void save(order, previous, c) } },
        })
    }, [save])

    return { pending, change }
}
