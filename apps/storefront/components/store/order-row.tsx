'use client'
// One order in an Orders list: what was bought, who bought it, the total and where it stands, with its next
// step as a button. A click on the row opens the order under it (order-detail.tsx); the button never does.
import type { ReactNode } from 'react'
import { Button } from '@mcloud/ui/kit/button'
import { Icon } from '@mcloud/ui/kit/icon'
import { Row } from '@mcloud/ui/kit/reach/row'
import type { ItemRow, OrderRow as Order } from '@/lib/admin/order-actions'
import { formatMoney, itemCount, nextStep, orderNote, stageLabel, type OrderChange } from './order-logic'

const MAX_STACK = 3

export function Thumb({ src, alt }: { src: string | null; alt: string }) {
    return (
        <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border-2 border-card bg-muted ring-1 ring-border">
            {src
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={src} alt={alt} className="h-full w-full object-cover" />
                : <Icon name="shopping_bag" size={16} className="text-muted-foreground" />}
        </span>
    )
}

// Overlapping thumbnails, so a seller recognises an order by what was bought. Past MAX_STACK, a +N chip.
function ProductStack({ items }: { items: readonly ItemRow[] }) {
    const shown = items.slice(0, MAX_STACK)
    const extra = items.length - shown.length
    if (shown.length === 0) return <Thumb src={null} alt="" />
    return (
        <span className="flex shrink-0 items-center -space-x-3">
            {shown.map((item, i) => <Thumb key={i} src={item.image_url} alt={item.title} />)}
            {extra > 0 && (
                <span className="flex h-10 w-10 items-center justify-center rounded-lg border-2 border-card bg-muted text-[0.75rem] font-semibold text-muted-foreground">+{extra}</span>
            )}
        </span>
    )
}

const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-KE', { day: 'numeric', month: 'short' })

export function OrderRow({ order, items, now, open, saving, onToggle, onChange, children }: {
    order: Order
    /** This order's items (thumbnails and count). */
    items: readonly ItemRow[]
    now: number
    open: boolean
    saving: boolean
    onToggle: () => void
    onChange: (change: OrderChange) => void
    /** The opened order, shown under the row. */
    children?: ReactNode
}) {
    const step = nextStep(order, now)
    const note = orderNote(order, now)
    const who = order.customer_phone ?? order.customer_email
    return (
        <div>
            <Row
                id={`order-${order.order_number}`}
                leading={<ProductStack items={items} />}
                title={<>#{order.order_number}{who && <span className="font-normal text-muted-foreground"> · {who}</span>}</>}
                subtitle={
                    <>
                        {itemCount(items.length)} · {stageLabel(order, now)} · {shortDate(order.created_at)}
                        {note && <span className="mt-0.5 block text-[0.875rem] text-foreground/80">{note}</span>}
                    </>
                }
                value={formatMoney(order.currency, order.total)}
                onClick={onToggle}
                expanded={open}
                action={step && (
                    <Button variant="primary" disabled={saving} onClick={() => onChange(step)} className="h-9 px-4 text-[0.9375rem]">
                        {step.label}
                    </Button>
                )}
            />
            {open && children}
        </div>
    )
}
