'use client'
// One order in an Orders list: what was bought (it leads), who bought it, the total and where it stands as a
// coloured chip, with its next step as a button. A click on the row opens the order under it
// (order-detail.tsx); the button never does.
import type { ReactNode } from 'react'
import { Button } from '@mcloud/ui/kit/button'
import { Icon } from '@mcloud/ui/kit/icon'
import { Row } from '@mcloud/ui/kit/reach/row'
import type { ItemRow, OrderRow as Order } from '@/lib/admin/order-actions'
import { cn } from '@mcloud/ui/utils'
import { formatMoney, nextStep, orderNote, orderTitle, shortOrderNumber, stageLabel, stageTone, type OrderChange, type StageTone } from './order-logic'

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

// One thumbnail, the first item's, at a fixed size so every row's text starts in the same place (the title
// already says "and 2 more").
function ProductThumb({ items }: { items: readonly ItemRow[] }) {
    const first = items[0]
    return <Thumb src={first?.image_url ?? null} alt={first?.title ?? ''} />
}

const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-KE', { day: 'numeric', month: 'short' })

const TONE_CLASS: Record<StageTone, string> = {
    waiting: 'bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-200',
    deliver: 'bg-sky-100 text-sky-900 dark:bg-sky-500/15 dark:text-sky-200',
    done: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-500/15 dark:text-emerald-200',
    muted: 'bg-muted text-muted-foreground',
    stopped: 'bg-red-100 text-red-900 dark:bg-red-500/15 dark:text-red-200',
}

/** Where the order stands, as a coloured chip so a list can be scanned. */
export function StageChip({ order, now }: { order: Order; now: number }) {
    return (
        <span className={cn('inline-flex items-center rounded-full px-2.5 py-0.5 text-[0.8125rem] font-semibold', TONE_CLASS[stageTone(order, now)])}>
            {stageLabel(order, now)}
        </span>
    )
}

export function OrderRow({ order, items, now, open, saving, onToggle, onChange, children }: {
    order: Order
    /** This order's items (thumbnails, title and count). */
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
    const total = formatMoney(order.currency, order.total)
    return (
        <div>
            <Row
                id={`order-${order.order_number}`}
                leading={<ProductThumb items={items} />}
                title={orderTitle(items)}
                subtitle={
                    <>
                        {/* On a phone the total sits here, under the title, instead of squeezing the row. */}
                        <span className="block font-semibold text-foreground md:hidden">{total}</span>
                        <span className="block">
                            {[who, `#${shortOrderNumber(order.order_number)}`, shortDate(order.created_at)].filter(Boolean).join(' · ')}
                        </span>
                        <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                            <StageChip order={order} now={now} />
                            {note && <span className="text-[0.875rem] text-foreground/80">{note}</span>}
                        </span>
                    </>
                }
                value={<span className="max-md:hidden">{total}</span>}
                onClick={onToggle}
                expanded={open}
                action={step && (
                    <Button variant="primary" disabled={saving} onClick={() => onChange(step)} className="h-10 px-4 text-[0.9375rem]">
                        {step.label}
                    </Button>
                )}
            />
            {open && children}
        </div>
    )
}
