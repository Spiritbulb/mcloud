'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@mcloud/ui/kit/button'
import { ConfirmDialog } from '@mcloud/ui/kit/confirm-dialog'
import { cancelOrder, deleteOrder } from '@/app/admin/orders/actions'
import { PageHeader } from '@mcloud/ui/kit/page-header'
import { Panel } from '@mcloud/ui/kit/panel'
import { Status, fulfillmentTone, orderStatusTone } from '@mcloud/ui/kit/badge'
import { FilterBar } from '@mcloud/ui/kit/filter-bar'
import { Pagination } from '@mcloud/ui/kit/pagination'
import { isFiltered, type ListQuery } from '@mcloud/ui/kit/list-query'
import { Table, Td, Th, Tr } from '@mcloud/ui/kit/table'
import { EmptyState } from '@mcloud/ui/kit/empty-state'
import { Notice } from '@mcloud/ui/kit/notice'
import { timeAgo, humanize } from '@mcloud/ui/kit/ui-logic'
import { ORDER_STATUSES } from './orders-filters'

type Order = {
    id: string
    order_number: string | null
    store_id: string | null
    customer_email: string | null
    total: number | null
    currency: string | null
    status: string | null
    fulfillment_status: string | null
    created_at: string
    store: { name: string | null; slug: string | null } | null
    canCancel: boolean
    canDelete: boolean
    /** Paid, or some amount came in: cancelling doesn't refund it. */
    moneyRecorded: boolean
}

type Pending = { kind: 'cancel' | 'delete'; order: Order } | null

export default function OrdersClient({
    orders,
    total,
    pages,
    q,
    error,
}: {
    orders: Order[]
    total: number
    pages: number
    q: ListQuery<'status'>
    error: string | null
}) {
    const [now] = useState(() => Date.now())
    const filtered = isFiltered(q)
    const router = useRouter()
    const [pending, setPending] = useState<Pending>(null)
    const [reason, setReason] = useState('')
    const [busy, setBusy] = useState(false)
    const [actionError, setActionError] = useState<string | null>(null)

    const open = (kind: 'cancel' | 'delete', order: Order) => { setPending({ kind, order }); setReason(''); setActionError(null) }
    const run = async () => {
        if (!pending) return
        setBusy(true)
        const res = pending.kind === 'cancel' ? await cancelOrder(pending.order.id, reason) : await deleteOrder(pending.order.id)
        setBusy(false)
        if (!res.ok) { setActionError(res.error); return }
        setPending(null)
        router.refresh()
    }

    return (
        <div className="mx-auto w-full max-w-page space-y-6">
            <PageHeader title="Orders" description={`${total.toLocaleString()} ${filtered ? (total === 1 ? 'match' : 'matches') : 'total'}`} />

            <FilterBar
                searchPlaceholder="Search order #, customer or store"
                filters={[{ name: 'status', label: 'Filter by status', allLabel: 'All statuses', options: ORDER_STATUSES }]}
            />

            {error && <Notice tone="error">Could not load orders: {error}</Notice>}

            <Panel flush>
                {orders.length === 0 ? (
                    <EmptyState icon="receipt_long" title="No orders found" description={filtered ? 'Try a different search or filter.' : undefined} />
                ) : (
                    <Table>
                        <thead>
                            <tr>
                                <Th>Order</Th>
                                <Th>Store</Th>
                                <Th>Customer</Th>
                                <Th align="right">Total</Th>
                                <Th>Status</Th>
                                <Th>Fulfillment</Th>
                                <Th align="right">Placed</Th>
                                <Th align="right"><span className="sr-only">Actions</span></Th>
                            </tr>
                        </thead>
                        <tbody>
                            {orders.map(order => (
                                <Tr key={order.id}>
                                    <Td><span className="font-mono text-[13px] max-md:font-medium">{order.order_number ?? '—'}</span></Td>
                                    <Td label="Store">
                                        {order.store?.slug ? (
                                            <a href={`/store/${order.store.slug}`} target="_blank" rel="noopener noreferrer" className="font-medium hover:text-primary hover:underline underline-offset-4">
                                                {order.store.name ?? '—'}
                                            </a>
                                        ) : '—'}
                                    </Td>
                                    <Td muted label="Customer">{order.customer_email ?? '—'}</Td>
                                    <Td align="right" label="Total">{order.currency} {order.total?.toLocaleString() ?? '—'}</Td>
                                    <Td label="Status"><Status tone={orderStatusTone(order.status)}>{humanize(order.status)}</Status></Td>
                                    <Td label="Fulfillment" muted={!order.fulfillment_status}>{order.fulfillment_status ? <Status tone={fulfillmentTone(order.fulfillment_status)}>{humanize(order.fulfillment_status)}</Status> : '—'}</Td>
                                    <Td align="right" muted label="Placed">{timeAgo(order.created_at, now)}</Td>
                                    <Td align="right" label="Actions">
                                        <span className="inline-flex gap-1.5">
                                            {order.canCancel && <Button size="sm" onClick={() => open('cancel', order)}>Cancel</Button>}
                                            {order.canDelete && <Button size="sm" variant="danger" onClick={() => open('delete', order)}>Delete</Button>}
                                        </span>
                                    </Td>
                                </Tr>
                            ))}
                        </tbody>
                    </Table>
                )}
            </Panel>

            <Pagination basePath="/admin/orders" q={q} pages={pages} total={total} newestFirst />

            <ConfirmDialog
                open={!!pending}
                title={pending?.kind === 'delete' ? `Delete order ${pending.order.order_number ?? ''}?` : `Cancel order ${pending?.order.order_number ?? ''}?`}
                description={pending?.kind === 'delete'
                    ? 'It and its lines are removed for good. This is logged.'
                    : pending?.order.moneyRecorded ? 'Cancelling does not refund the customer. This is logged.' : 'This is logged.'}
                confirmLabel={pending?.kind === 'delete' ? 'Delete order' : 'Cancel order'}
                cancelLabel="Keep order"
                busy={busy}
                confirmDisabled={pending?.kind === 'cancel' && reason.trim().length < 3}
                onConfirm={() => void run()}
                onCancel={() => setPending(null)}
            >
                {pending?.kind === 'cancel' && (
                    <label className="block space-y-1.5 text-[0.875rem]">
                        <span className="font-medium">Reason</span>
                        <input
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                            maxLength={200}
                            placeholder="e.g. test order"
                            className="w-full rounded-md border border-border bg-background px-3 py-2 text-base"
                        />
                    </label>
                )}
                {actionError && <Notice tone="error">{actionError}</Notice>}
            </ConfirmDialog>
        </div>
    )
}
