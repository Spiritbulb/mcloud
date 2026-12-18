'use client'
// The store's Orders page (docs/superpowers/specs/2026-12-08-reach-orders-design.md): To do (waiting for payment,
// then to deliver), Done and All, each order with its next step on the row and Undo on every change.

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { getOrder, listOrderItems, listOrders, listTodoOrders, type ItemRow, type OrderRow as Order } from '@/lib/admin/order-actions'
import { Button } from '@mcloud/ui/kit/button'
import { ConfirmDialog } from '@mcloud/ui/kit/confirm-dialog'
import { needsPaymentPrompt } from '@/lib/order-payment-logic'
import type { OrderChange } from './order-logic'
import { LoadError } from '@mcloud/ui/kit/load-error'
import { Notice } from '@mcloud/ui/kit/notice'
import { PageHeader } from '@mcloud/ui/kit/page-header'
import { Section } from '@mcloud/ui/kit/reach/section'
import { SegmentedControl } from '@mcloud/ui/kit/reach/segmented-control'
import { Sentence } from '@mcloud/ui/kit/reach/sentence'
import { Skeleton, Spinner } from '@mcloud/ui/kit/skeleton'
import { helpFor } from '@/lib/help-links'
import { OrderDetail, type OrderItem, type OrderStore } from './order-detail'
import { OrderRow } from './order-row'
import { promoteToTodo } from './order-changes-logic'
import { useOrderChanges, type UpdateOrders } from './use-order-changes'
import {
    UNPAID_AFTER_DAYS,
    type InitialView,
    type OrderFilter,
    type OrderTab,
    type OrderView,
    ordersInView,
    ordersSentence,
    statusLabel,
    tabOf,
    todoGroups,
} from './order-logic'

type Load = 'loading' | 'ready' | 'error'
type PagedView = Exclude<OrderView, 'todo'>
type Paged = { view: PagedView | null; load: Load; orders: Order[]; hasMore: boolean; more: boolean }

const TABS = [
    { value: 'todo', label: 'To do' },
    { value: 'done', label: 'Done' },
    { value: 'all', label: 'All' },
] as const

const ANCHOR = { awaiting: 'waiting-for-payment', 'to-deliver': 'to-deliver' } as const

/** The paged view a tab or a single-status filter reads from (To do has its own uncapped load). */
function pagedViewFor(tab: OrderTab, filter: OrderFilter | null): PagedView | null {
    if (filter === 'paid' || filter === 'fulfilled' || filter === 'cancelled') return filter
    return tab === 'todo' ? null : tab
}

/** On screen it is "Delivered", never "Fulfilled". */
const viewTitle = (view: 'paid' | 'fulfilled' | 'cancelled') => (view === 'fulfilled' ? 'Delivered' : statusLabel(view))

export default function OrderSettings({ storeId, store, initial }: { storeId: string; store: OrderStore; initial: InitialView }) {
    const router = useRouter()
    const pathname = usePathname()
    // One clock per visit, so lists don't reshuffle between renders.
    const [now] = useState(() => Date.now())

    const [tab, setTab] = useState<OrderTab>(initial.tab)
    const [filter, setFilter] = useState<OrderFilter | null>(initial.filter)
    const [todo, setTodo] = useState<{ load: Load; orders: Order[] }>({ load: 'loading', orders: [] })
    const [paged, setPaged] = useState<Paged>({ view: null, load: 'loading', orders: [], hasMore: false, more: false })
    const [previews, setPreviews] = useState<Record<string, ItemRow[]>>({})
    const [details, setDetails] = useState<Record<string, OrderItem[]>>({})
    const [openId, setOpenId] = useState<string | null>(null)
    const [pinned, setPinned] = useState<Order | null>(null)
    const [notFound, setNotFound] = useState<string | null>(null)
    const scrollTarget = useRef<string | null>(initial.order || !initial.scrollTo ? null : ANCHOR[initial.scrollTo])

    const addPreviews = useCallback((rows: ItemRow[], ids: string[]) => {
        setPreviews((prev) => {
            const next = { ...prev }
            for (const id of ids) next[id] = rows.filter((r) => r.order_id === id)
            return next
        })
    }, [])

    const loadItems = useCallback(async (orderId: string) => {
        const res = await listOrderItems(storeId, orderId)
        setDetails((d) => ({ ...d, [orderId]: res.ok ? (res.items as OrderItem[]) : [] }))
    }, [storeId])

    // Loads only set state once the server answers (the page starts in 'loading'; retries set it themselves).
    const loadTodo = useCallback(() => listTodoOrders(storeId).then((res) => {
        if (!res.ok) { setTodo({ load: 'error', orders: [] }); return }
        addPreviews(res.itemRows, res.orders.map((o) => o.id))
        setTodo({ load: 'ready', orders: res.orders })
    }), [storeId, addPreviews])

    const loadPaged = useCallback((view: PagedView, before?: string) => listOrders(storeId, { view, before }).then((res) => {
        if (!res.ok) { setPaged((p) => (before ? { ...p, more: false } : { ...p, view, load: 'error' })); return }
        addPreviews(res.itemRows, res.orders.map((o) => o.id))
        setPaged((p) => ({ view, load: 'ready', orders: before ? [...p.orders, ...res.orders] : res.orders, hasMore: res.hasMore, more: false }))
    }), [storeId, addPreviews])

    useEffect(() => { void loadTodo() }, [loadTodo])

    const pagedView = pagedViewFor(tab, filter)
    const pagedLoaded = paged.view
    useEffect(() => {
        if (pagedView && pagedLoaded !== pagedView) void loadPaged(pagedView)
    }, [pagedView, pagedLoaded, loadPaged])

    // ?order=: find it wherever it is, show its list and open it.
    useEffect(() => {
        const number = initial.order
        if (!number) return
        let live = true
        void getOrder(storeId, number).then((res) => {
            if (!live) return
            if (!res.ok || !res.order) { setNotFound(number); return }
            const order = res.order
            addPreviews(res.itemRows, [order.id])
            setPinned(order)
            setTab(tabOf(order, now))
            setOpenId(order.id)
            scrollTarget.current = `order-${order.order_number}`
            void loadItems(order.id)
        })
        return () => { live = false }
    }, [storeId, initial.order, now, addPreviews, loadItems])

    // Scroll once the target has rendered (a section from ?filter=, or the linked order).
    useEffect(() => {
        const id = scrollTarget.current
        const el = id ? document.getElementById(id) : null
        if (el) { el.scrollIntoView({ block: 'start', behavior: 'smooth' }); scrollTarget.current = null }
    })

    const update: UpdateOrders = useCallback((fn) => {
        setTodo((t) => ({ ...t, orders: fn(t.orders) }))
        setPaged((p) => ({ ...p, orders: fn(p.orders) }))
        setPinned((o) => (o ? fn([o])[0] : o))
    }, [])
    // An order sent back to To do from Done or All joins To do's own list, so it stays there after a tab change.
    const keepInTodo = useCallback((order: Order) => setTodo((t) => ({ ...t, orders: promoteToTodo(t.orders, order, now) })), [now])
    const { pending, change, confirmPaid, rejectShopperCode } = useOrderChanges(storeId, update, keepInTodo)
    // Delivering an unpaid order asks first: pay on delivery is allowed, but the owner says whether money came in.
    const [prompt, setPrompt] = useState<{ order: Order; change: OrderChange } | null>(null)
    const [prompting, setPrompting] = useState(false)
    const answerPrompt = async (markPaid: boolean) => {
        if (!prompt) return
        setPrompting(true)
        const { order, change: c } = prompt
        const paid = markPaid ? await confirmPaid(order) : true
        setPrompting(false)
        setPrompt(null)
        if (paid) void change(markPaid ? { ...order, status: 'paid' } : order, c)
    }

    const toggle = (order: Order) => {
        if (openId === order.id) { setOpenId(null); return }
        setOpenId(order.id)
        if (!details[order.id]) void loadItems(order.id)
    }

    /** Back to the plain lists: drop ?filter= and ?order= from the address. */
    const clearLink = () => {
        setFilter(null)
        setNotFound(null)
        if (initial.filter || initial.order || initial.scrollTo) router.replace(pathname, { scroll: false })
    }

    // Every loaded order (pinned, To do, the paged view), so a changed order shows in its new list at once and
    // Undo brings it back. update() keeps the copies in step.
    const known = useMemo(() => [...(pinned ? [pinned] : []), ...todo.orders, ...paged.orders], [pinned, todo.orders, paged.orders])
    const groups = useMemo(() => todoGroups(ordersInView(known, 'all', now), now), [known, now])

    const row = (order: Order) => {
        const onChange = (c: OrderChange) => (needsPaymentPrompt(order, c) ? setPrompt({ order, change: c }) : void change(order, c))
        const saving = !!pending[order.id]
        return (
            <OrderRow key={order.id} order={order} items={previews[order.id] ?? []} now={now} open={openId === order.id} saving={saving} onToggle={() => toggle(order)} onChange={onChange}>
                <OrderDetail order={order} store={store} items={details[order.id]} saving={saving} onChange={onChange} onConfirmPayment={() => void confirmPaid(order)} onRejectCode={() => void rejectShopperCode(order)} />
            </OrderRow>
        )
    }

    const showAll = <TextButton onClick={() => { clearLink(); setTab('todo') }}>Show all orders</TextButton>

    const todoBody = () => {
        if (todo.load === 'loading') return <RowsSkeleton />
        if (todo.load === 'error') return <Card><LoadError title="Couldn't load your orders" onRetry={() => { setTodo((t) => ({ ...t, load: 'loading' })); void loadTodo() }} /></Card>
        if (filter === 'to-confirm' || filter === 'underpaid') {
            const list = ordersInView(known, filter, now)
            return list.length > 0
                ? <Section caption={statusLabel(filter)} action={showAll}>{list.map(row)}</Section>
                : <EmptyList text={`No orders ${statusLabel(filter).toLowerCase()} right now.`} action={showAll} />
        }
        if (groups.awaiting.length === 0 && groups.toDeliver.length === 0) {
            return <EmptyList text="Nothing to do. New orders show up here." action={<TextButton onClick={() => setTab('all')}>See all orders</TextButton>} />
        }
        return (
            <>
                {groups.awaiting.length > 0 && (
                    <div id={ANCHOR.awaiting} className="scroll-mt-24"><Section caption="Waiting for payment">{groups.awaiting.map(row)}</Section></div>
                )}
                {groups.toDeliver.length > 0 && (
                    <div id={ANCHOR['to-deliver']} className="scroll-mt-24"><Section caption="To deliver">{groups.toDeliver.map(row)}</Section></div>
                )}
            </>
        )
    }

    const pagedBody = (view: PagedView) => {
        if (paged.view !== view || paged.load === 'loading') return <RowsSkeleton /> // a view not loaded yet, or a retry
        if (paged.load === 'error') return <Card><LoadError title="Couldn't load your orders" onRetry={() => { setPaged((p) => ({ ...p, load: 'loading' })); void loadPaged(view) }} /></Card>
        const list = ordersInView(known, view, now, pinned?.id)
        const single = view === 'paid' || view === 'fulfilled' || view === 'cancelled' ? view : null
        if (list.length === 0) {
            const text = single ? `No ${viewTitle(single).toLowerCase()} orders.` : view === 'all' ? 'No orders yet. Orders from your storefront show up here.' : 'Nothing done yet.'
            return <EmptyList text={text} action={single ? showAll : undefined} />
        }
        return (
            <div className="space-y-4">
                <Section caption={single ? viewTitle(single) : undefined} action={single ? showAll : undefined}>{list.map(row)}</Section>
                {paged.hasMore && (
                    <div className="flex justify-center">
                        <Button disabled={paged.more} onClick={() => { setPaged((p) => ({ ...p, more: true })); void loadPaged(view, paged.orders.at(-1)?.created_at) }}>
                            {paged.more && <Spinner size={13} />}
                            Show more
                        </Button>
                    </div>
                )}
            </div>
        )
    }

    return (
        <div className="space-y-6">
            <PageHeader help={helpFor('orders')} title="Orders" />
            {todo.load === 'ready' && (
                <Sentence
                    parts={ordersSentence(
                        { awaiting: groups.awaiting.length, toDeliver: groups.toDeliver.length },
                        { awaiting: `#${ANCHOR.awaiting}`, toDeliver: `#${ANCHOR['to-deliver']}` },
                    )}
                />
            )}
            {notFound && <Notice tone="warning">Order #{notFound} wasn&apos;t found in this store.</Notice>}

            <div className="space-y-2">
                <SegmentedControl label="Which orders" options={TABS} value={tab} onChange={(t) => { clearLink(); setTab(t) }} />
                {tab !== 'all' && !filter && (
                    <p className="px-1 text-[0.875rem] text-muted-foreground">Orders not paid within {UNPAID_AFTER_DAYS} days move to Done as Not paid.</p>
                )}
            </div>

            <div className="space-y-6">{pagedView ? pagedBody(pagedView) : todoBody()}</div>

            <ConfirmDialog
                open={!!prompt}
                title="Did the customer pay on delivery?"
                description={prompt ? `Order #${prompt.order.order_number} isn't marked paid yet.` : undefined}
                confirmLabel="Mark paid too"
                tone="primary"
                busy={prompting}
                onConfirm={() => void answerPrompt(true)}
                secondaryLabel="Deliver only"
                onSecondary={() => void answerPrompt(false)}
                onCancel={() => setPrompt(null)}
            />
        </div>
    )
}

function Card({ children }: { children: ReactNode }) {
    return <div className="rounded-2xl border border-border bg-card">{children}</div>
}

function TextButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
    return <button type="button" onClick={onClick} className="font-semibold text-primary hover:underline">{children}</button>
}

function EmptyList({ text, action }: { text: string; action?: ReactNode }) {
    return (
        <Card>
            <div className="px-5 py-10 text-center">
                <p className="text-[1rem] text-foreground">{text}</p>
                {action && <p className="mt-2 text-[0.9375rem]">{action}</p>}
            </div>
        </Card>
    )
}

function RowsSkeleton() {
    return (
        <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
            {[0, 1, 2].map((i) => (
                <div key={i} className="flex items-center gap-4 px-5 py-4">
                    <Skeleton className="h-10 w-10 rounded-lg" />
                    <div className="flex-1 space-y-2"><Skeleton className="h-4 w-40" /><Skeleton className="h-3 w-64" /></div>
                    <Skeleton className="h-9 w-28 rounded-md" />
                </div>
            ))}
        </div>
    )
}
