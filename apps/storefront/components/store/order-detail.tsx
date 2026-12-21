'use client'
// An opened order, under its row: contact, items, the customer's note, totals, and two switches for payment
// and delivery.
import { Icon } from '@mcloud/ui/kit/icon'
import { Loading } from '@mcloud/ui/kit/loading'
import type { OrderRow as Order } from '@/lib/admin/order-actions'
import { Thumb } from './order-row'
import { cn } from '@mcloud/ui/utils'
import { SegmentedControl } from '@mcloud/ui/kit/reach/segmented-control'
import { Button, buttonClass } from '@mcloud/ui/kit/button'
import { ConfirmDialog } from '@mcloud/ui/kit/confirm-dialog'
import { useState } from 'react'
import { shopperCode } from '@/lib/order-payment-logic'
import { awaitingNewCode, lastRejectedCode, orderWhatsappLink } from './order-whatsapp-logic'
import { deliverTo } from '@mcloud/merchant/checkout-details-logic'
import { DELIVERY_CHOICES, PAYMENT_CHOICES, choiceChange, currentDelivery, formatMoney, type OrderChange } from './order-logic'

export type OrderItem = {
    id: string
    title: string
    variant_title: string | null
    quantity: number
    price: number
    total: number
    image_url: string | null
}

/** What the WhatsApp message needs about the store: its name and where its order pages live. */
export type OrderStore = { name: string; ordersUrl: string }

export function OrderDetail({ order, store, items, saving, onChange, onConfirmPayment, onRejectCode }: {
    order: Order
    store: OrderStore
    /** Undefined while loading. */
    items: OrderItem[] | undefined
    saving: boolean
    onChange: (change: OrderChange) => void
    onConfirmPayment: () => void
    onRejectCode: () => void
}) {
    const totals = [
        { label: 'Subtotal', value: order.subtotal },
        { label: 'Tax', value: order.tax },
        { label: 'Shipping', value: order.shipping },
        { label: 'Discount', value: -order.discount },
    ].filter((r) => Number(r.value) !== 0)
    const destination = deliverTo(order.shipping_address)
    const whatsapp = orderWhatsappLink(order, { name: store.name, orderUrl: `${store.ordersUrl}/${encodeURIComponent(order.order_number)}` })

    return (
        <div className="grid gap-6 border-t border-border bg-muted/30 px-5 py-5 md:grid-cols-[minmax(0,1fr)_17rem]">
            <div className="min-w-0 space-y-4">
                {order.customer_email || order.customer_phone ? (
                    <div className="flex flex-wrap gap-x-5 gap-y-1 text-[0.875rem] text-muted-foreground">
                        {order.customer_phone && <a href={`tel:${order.customer_phone}`} className="inline-flex items-center gap-1.5 hover:text-foreground"><Icon name="call" size={16} />{order.customer_phone}</a>}
                        {whatsapp && <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 hover:text-foreground"><Icon name="chat" size={16} />WhatsApp</a>}
                        {order.customer_email && <a href={`mailto:${order.customer_email}`} className="inline-flex items-center gap-1.5 hover:text-foreground"><Icon name="mail" size={16} />{order.customer_email}</a>}
                    </div>
                ) : (
                    <p className="text-[0.875rem] text-muted-foreground">No contact on file.</p>
                )}

                {destination && (
                    <div className="rounded-xl border border-border bg-card p-3 text-[0.875rem]">
                        <p className="mb-1 text-[0.8125rem] font-semibold text-muted-foreground">Deliver to</p>
                        {destination.name && <p className="text-foreground">{destination.name}</p>}
                        {destination.area && <p className="text-muted-foreground">{destination.area}</p>}
                        {destination.address && <p className="whitespace-pre-line text-muted-foreground">{destination.address}</p>}
                    </div>
                )}

                {items === undefined ? (
                    <Loading label="Loading items…" className="min-h-24 py-6" />
                ) : items.length > 0 && (
                    <ul className="divide-y divide-border rounded-xl border border-border bg-card">
                        {items.map((item) => (
                            <li key={item.id} className="flex items-center gap-3 px-3 py-2.5">
                                <Thumb src={item.image_url} alt={item.title} />
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate text-[0.9375rem] text-foreground">{item.title}</span>
                                    {item.variant_title && <span className="block text-[0.8125rem] text-muted-foreground">{item.variant_title}</span>}
                                </span>
                                <span className="text-[0.875rem] text-muted-foreground">×{item.quantity}</span>
                                <span className="w-24 text-right text-[0.9375rem] tabular-nums">{formatMoney(order.currency, item.total)}</span>
                            </li>
                        ))}
                    </ul>
                )}

                {order.notes && (
                    <div className="rounded-xl border border-border bg-card p-3">
                        <p className="mb-1 text-[0.8125rem] font-semibold text-muted-foreground">Customer note</p>
                        <p className="text-[0.9375rem] text-foreground">{order.notes}</p>
                    </div>
                )}
            </div>

            <div className="space-y-4">
                <dl className="space-y-1.5 text-[0.875rem]">
                    {totals.map((row) => (
                        <div key={row.label} className="flex justify-between text-muted-foreground">
                            <dt>{row.label}</dt>
                            <dd className="tabular-nums">{formatMoney(order.currency, row.value)}</dd>
                        </div>
                    ))}
                    <div className="flex justify-between border-t border-border pt-1.5 text-[0.9375rem] font-semibold text-foreground">
                        <dt>Total</dt>
                        <dd className="tabular-nums">{formatMoney(order.currency, order.total)}</dd>
                    </div>
                </dl>
                {order.status === 'pending' && shopperCode(order) && (
                    <CodePanel code={shopperCode(order) as string} saving={saving} onConfirm={onConfirmPayment} onReject={onRejectCode} />
                )}
                {awaitingNewCode(order) && (
                    <RejectedPanel code={lastRejectedCode(order)} whatsapp={whatsapp} emailed={!!order.customer_email} />
                )}
                {/* Where the order stands, as two switches: each shows the current state and changes it in one tap
                    (with Undo, like the row's button). */}
                <div className={cn('space-y-3', saving && 'pointer-events-none opacity-60')} aria-busy={saving}>
                    <Switch label="Payment" field="status" value={order.status} choices={PAYMENT_CHOICES} onChange={onChange} />
                    <Switch label="Delivery" field="fulfillment_status" value={currentDelivery(order)} choices={DELIVERY_CHOICES} onChange={onChange} />
                </div>
            </div>
        </div>
    )
}

function Switch({ label, field, value, choices, onChange }: {
    label: string
    field: OrderChange['field']
    value: string
    choices: readonly { value: string; label: string }[]
    onChange: (change: OrderChange) => void
}) {
    return (
        <div className="space-y-1.5">
            <p className="text-[0.8125rem] font-semibold text-muted-foreground">{label}</p>
            <SegmentedControl
                label={label}
                options={choices}
                value={value}
                onChange={(v) => { if (v !== value) onChange(choiceChange(field, v)) }}
                className="flex w-full [&>button]:flex-1 [&>button]:px-2"
            />
        </div>
    )
}

/** The M-Pesa code the shopper typed, for the store owner to check against their M-Pesa messages. */
function CodePanel({ code, saving, onConfirm, onReject }: { code: string; saving: boolean; onConfirm: () => void; onReject: () => void }) {
    const copy = () => { navigator.clipboard?.writeText(code).catch(() => {}) }
    // Rejecting asks the shopper to send the code again, so a mis-tap is caught here first.
    const [asking, setAsking] = useState(false)
    return (
        <div className="space-y-2.5 rounded-xl border border-border bg-card p-3">
            <p className="text-[0.8125rem] font-semibold text-muted-foreground">Customer&apos;s M-Pesa code</p>
            <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[1.25rem] font-semibold tracking-wider text-foreground">{code}</span>
                <button type="button" onClick={copy} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[0.8125rem] font-semibold text-primary hover:bg-muted">
                    <Icon name="content_copy" size={16} />Copy
                </button>
            </div>
            <p className="text-[0.8125rem] text-muted-foreground">Check this code in your M-Pesa messages.</p>
            <div className="flex flex-wrap gap-2">
                <Button variant="primary" onClick={onConfirm} disabled={saving}>Confirm payment</Button>
                <Button onClick={() => setAsking(true)} disabled={saving}>Code is wrong</Button>
            </div>
            <ConfirmDialog
                open={asking}
                title={`Reject code ${code}?`}
                description="The customer is asked to check it and send it again."
                confirmLabel="Code is wrong"
                cancelLabel="Keep code"
                onConfirm={() => { setAsking(false); onReject() }}
                onCancel={() => setAsking(false)}
            />
        </div>
    )
}

/** After "Code is wrong": what the customer has been told, and a one-tap way to tell them yourself. */
function RejectedPanel({ code, whatsapp, emailed }: { code: string | null; whatsapp: string | null; emailed: boolean }) {
    return (
        <div className="space-y-2.5 rounded-xl border border-border bg-card p-3">
            <p className="text-[0.8125rem] font-semibold text-muted-foreground">Waiting for a new code</p>
            <p className="text-[0.875rem] text-foreground">
                You said {code ? <span className="font-mono font-semibold">{code}</span> : 'the code'} was wrong. The customer can send
                another from their order page{emailed ? ', and we emailed them to say so' : ''}.
            </p>
            {whatsapp ? (
                <a href={whatsapp} target="_blank" rel="noopener noreferrer" className={buttonClass('primary')}>
                    <Icon name="chat" size={16} />Message on WhatsApp
                </a>
            ) : (
                !emailed && <p className="text-[0.8125rem] text-muted-foreground">They left no phone or email, so they only see this if they open their order.</p>
            )}
        </div>
    )
}
