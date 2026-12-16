import { test } from 'node:test'
import assert from 'node:assert/strict'
import { joinParts } from '@mcloud/ui/kit/reach/sentence-logic'
import {
    FULFILLMENT_STATUSES, PAYMENT_STATUSES, UNPAID_AFTER_DAYS, filterOrders, formatMoney, initialView, itemCount, matches,
    nextStep, orderNote, orderStage, orderViewQuery, ordersSentence, parseOrderFilter, stageLabel, statusLabel,
    ordersInView, tabOf, toPostgrest, todoGroups, type StageFacts,
    DELIVERY_CHOICES, PAYMENT_CHOICES, choiceChange, currentDelivery, orderTitle, shortOrderNumber, stageTone,
} from './order-logic.ts'

const ORDERS = [
    { id: 'a', status: 'pending', fulfillment_status: 'unfulfilled', total: 4 },
    { id: 'b', status: 'paid', fulfillment_status: 'fulfilled', total: 141 },
    { id: 'c', status: 'pending', fulfillment_status: 'unfulfilled', total: 56 },
    { id: 'd', status: 'paid', fulfillment_status: 'fulfilled', total: '380' },
    { id: 'e', status: 'cancelled', fulfillment_status: 'unfulfilled', total: 10 },
]

test('filters match payment or fulfilment status; "all" keeps everything', () => {
    assert.equal(filterOrders(ORDERS, 'all').length, 5)
    assert.deepEqual(filterOrders(ORDERS, 'pending').map((o) => o.id), ['a', 'c'])
    assert.deepEqual(filterOrders(ORDERS, 'fulfilled').map((o) => o.id), ['b', 'd'])
    assert.deepEqual(filterOrders(ORDERS, 'cancelled').map((o) => o.id), ['e'])
})

test('labels and money', () => {
    assert.equal(statusLabel('partially_paid'), 'Partially paid')
    assert.equal(statusLabel('paid'), 'Paid')
    assert.equal(statusLabel(null), '—')
    assert.equal(itemCount(1), '1 item')
    assert.equal(itemCount(3), '3 items')
    assert.equal(itemCount(undefined), '0 items')
    assert.match(formatMoney('KES', 2795), /^KES 2,795$/)
})

test('settable statuses stay inside the database check constraints', () => {
    // Copied from orders_status_check / orders_fulfillment_status_check (2026-10-23). If a migration
    // widens them, update both: an offered value outside them fails every save.
    const dbStatus = ['pending', 'paid', 'fulfilled', 'cancelled', 'refunded']
    const dbFulfillment = ['unfulfilled', 'partially_fulfilled', 'fulfilled']
    for (const s of PAYMENT_STATUSES) assert.ok(dbStatus.includes(s), s)
    for (const s of FULFILLMENT_STATUSES) assert.ok(dbFulfillment.includes(s), s)
})

const NOW = Date.parse('2026-11-27T12:00:00Z')
const HOUR = 3_600_000
const ago = (ms: number) => new Date(NOW - ms).toISOString()
const FACTS = [
    { id: 'sale', status: 'paid', fulfillment_status: 'unfulfilled', total: 1, payment_status: 'completed', created_at: ago(5 * HOUR) },
    { id: 'done', status: 'paid', fulfillment_status: 'fulfilled', total: 1, payment_status: 'completed', created_at: ago(5 * HOUR) },
    { id: 'recent', status: 'pending', fulfillment_status: 'unfulfilled', total: 1, payment_status: 'failed', created_at: ago(2 * HOUR) },
    { id: 'old', status: 'pending', fulfillment_status: 'unfulfilled', total: 1, payment_status: 'failed', created_at: ago(72 * HOUR) },
    { id: 'short', status: 'pending', fulfillment_status: 'unfulfilled', total: 1, payment_status: 'underpaid', created_at: ago(30 * 60_000) },
]

test('parseOrderFilter accepts known ids and falls back to "all"', () => {
    assert.equal(parseOrderFilter('to-fulfil'), 'to-fulfil')
    assert.equal(parseOrderFilter('bogus'), 'all')
    assert.equal(parseOrderFilter(undefined), 'all')
    assert.equal(parseOrderFilter(['underpaid', 'x']), 'underpaid')
})

test('new filters delegate to the shared order rules', () => {
    assert.deepEqual(filterOrders(FACTS, 'to-fulfil').map((o) => o.id), ['sale'])
    assert.deepEqual(filterOrders(FACTS, 'to-confirm', NOW).map((o) => o.id), ['recent'])
    assert.deepEqual(filterOrders(FACTS, 'underpaid').map((o) => o.id), ['short'])
    assert.deepEqual(filterOrders(FACTS, 'paid').map((o) => o.id), ['sale', 'done'])
})

test('labels and counts cover the new filters', () => {
    assert.equal(statusLabel('to-fulfil'), 'To fulfil')
    assert.equal(statusLabel('to-confirm'), 'To confirm')
    assert.equal(statusLabel('underpaid'), 'Underpaid')
    assert.equal(filterOrders(FACTS, 'to-fulfil', NOW).length, 1)
    assert.equal(filterOrders(FACTS, 'to-confirm', NOW).length, 1)
    assert.equal(filterOrders(FACTS, 'underpaid', NOW).length, 1)
})

// ── Stages, notes and list filters for the Reach Orders page (docs/superpowers/specs/2026-12-08-reach-orders-design.md)

const DEC8 = Date.parse('2026-12-08T12:00:00Z')
const daysAgo = (days: number) => new Date(DEC8 - days * 86_400_000).toISOString()
const o = (p: Partial<StageFacts>): StageFacts => ({ status: 'pending', fulfillment_status: 'unfulfilled', created_at: daysAgo(1), total: 850, currency: 'KES', ...p })

test('stages', () => {
    assert.equal(UNPAID_AFTER_DAYS, 7)
    assert.equal(orderStage(o({}), DEC8), 'awaiting-payment')
    assert.equal(orderStage(o({ created_at: daysAgo(7) }), DEC8), 'not-paid', 'exactly 7 days is not paid')
    assert.equal(orderStage(o({ created_at: daysAgo(6.99) }), DEC8), 'awaiting-payment')
    assert.equal(orderStage(o({ status: 'paid' }), DEC8), 'to-deliver')
    assert.equal(orderStage(o({ status: 'paid', fulfillment_status: null }), DEC8), 'to-deliver', 'null fulfilment is undelivered')
    assert.equal(orderStage(o({ status: 'paid', fulfillment_status: 'partially_fulfilled' }), DEC8), 'to-deliver')
    assert.equal(orderStage(o({ status: 'paid', fulfillment_status: 'fulfilled' }), DEC8), 'delivered')
    assert.equal(orderStage(o({ status: 'refunded' }), DEC8), 'refunded')
    assert.equal(orderStage(o({ status: 'cancelled' }), DEC8), 'cancelled')
    assert.equal(orderStage(o({ status: 'fulfilled' }), DEC8), 'other')
    assert.equal(tabOf(o({ status: 'fulfilled' }), DEC8), 'done', 'legacy statuses are listed in Done')
    assert.equal(tabOf(o({}), DEC8), 'todo')
    assert.equal(tabOf(o({ status: 'paid', fulfillment_status: 'fulfilled' }), DEC8), 'done')
})

test('labels and next step', () => {
    assert.equal(stageLabel(o({}), DEC8), 'Waiting for payment')
    assert.equal(stageLabel(o({ status: 'paid' }), DEC8), 'Paid · Not delivered')
    assert.equal(stageLabel(o({ status: 'paid', fulfillment_status: 'partially_fulfilled' }), DEC8), 'Paid · Partly delivered')
    assert.equal(stageLabel(o({ status: 'paid', fulfillment_status: 'fulfilled' }), DEC8), 'Delivered')
    assert.equal(stageLabel(o({ created_at: daysAgo(8) }), DEC8), 'Not paid')
    assert.equal(stageLabel(o({ status: 'refunded' }), DEC8), 'Refunded')
    assert.equal(stageLabel(o({ status: 'cancelled' }), DEC8), 'Cancelled')
    assert.equal(stageLabel(o({ status: 'partially_paid' }), DEC8), 'Partially paid')
    assert.deepEqual(nextStep(o({}), DEC8), { field: 'status', value: 'paid', label: 'Mark paid' })
    assert.deepEqual(nextStep(o({ status: 'paid' }), DEC8), { field: 'fulfillment_status', value: 'fulfilled', label: 'Mark delivered' })
    for (const p of [{ status: 'paid', fulfillment_status: 'fulfilled' }, { created_at: daysAgo(8) }, { status: 'cancelled' }, { status: 'fulfilled' }])
        assert.equal(nextStep(o(p), DEC8), null, JSON.stringify(p))
})

test('orderNote shows the shopper\'s code', () => {
    assert.equal(orderNote(o({ mpesa_code: 'QK3ABC', payment_status: 'submitted' }), DEC8), 'M-Pesa code QK3ABC: check your M-Pesa messages.')
    assert.equal(orderNote(o({ mpesa_code: 'QK3ABC', payment_status: 'submitted', created_at: daysAgo(5) }), DEC8), 'M-Pesa code QK3ABC: check your M-Pesa messages.', 'shown whatever the age')
    assert.equal(orderNote(o({ mpesa_code: 'SAF123', payment_status: 'underpaid', amount_paid: '500' }), DEC8), 'Customer paid KES 500 of 850', 'an STK receipt on an underpaid order keeps the underpaid note')
    assert.equal(orderNote(o({ status: 'paid', mpesa_code: 'QK3ABC', payment_status: 'submitted' }), DEC8), null, 'only while pending')
})

test('a rejected code says the store is waiting for the customer', () => {
    assert.equal(orderNote(o({ payment_status: 'code_rejected' }), DEC8), 'Code rejected. Waiting for the customer to send it again.')
    assert.equal(orderNote(o({ status: 'paid', payment_status: 'code_rejected' }), DEC8), null)
})

test('notes', () => {
    assert.equal(orderNote(o({ created_at: daysAgo(0.1), payment_status: 'submitted' }), DEC8), 'Customer may have paid. Check your M-Pesa messages.')
    assert.equal(orderNote(o({ payment_status: 'underpaid', amount_paid: '500' }), DEC8), 'Customer paid KES 500 of 850')
    assert.equal(orderNote(o({ payment_status: 'underpaid', amount_paid: '500', currency: 'USD', total: 10 }), DEC8), 'Customer paid less than the total')
    assert.equal(orderNote(o({ status: 'paid' }), DEC8), null)
    assert.equal(orderNote(o({ created_at: daysAgo(0.01) }), DEC8), null, 'under an hour: too soon to confirm')
    assert.equal(orderNote(o({ created_at: daysAgo(3) }), DEC8), null, 'past 48 hours: no longer to confirm')
    assert.equal(orderNote(o({}), DEC8), 'Customer may have paid. Check your M-Pesa messages.', 'the shared rule: any pending order 1 to 48 hours old')
})

const FIXTURES: StageFacts[] = [
    o({}), o({ created_at: daysAgo(7) }), o({ created_at: daysAgo(6.99) }), o({ created_at: daysAgo(30) }),
    o({ status: 'paid' }), o({ status: 'paid', fulfillment_status: null }), o({ status: 'paid', fulfillment_status: 'partially_fulfilled' }),
    o({ status: 'paid', fulfillment_status: 'fulfilled' }), o({ status: 'refunded' }), o({ status: 'cancelled' }),
    o({ status: 'fulfilled' }), o({ status: 'fulfilled', fulfillment_status: 'fulfilled' }), o({ status: 'cancelled', fulfillment_status: null }),
]

test('each view filter agrees with the stage logic', () => {
    for (const f of FIXTURES) {
        assert.equal(matches(orderViewQuery('todo', DEC8)!, f), tabOf(f, DEC8) === 'todo', `todo ${JSON.stringify(f)}`)
        assert.equal(matches(orderViewQuery('done', DEC8)!, f), tabOf(f, DEC8) === 'done', `done ${JSON.stringify(f)}`)
        for (const v of ['paid', 'fulfilled', 'cancelled'] as const)
            assert.equal(matches(orderViewQuery(v, DEC8)!, f), filterOrders([f], v, DEC8).length === 1, `${v} ${JSON.stringify(f)}`)
    }
    assert.equal(orderViewQuery('all', DEC8), null)
})

test('toPostgrest', () => {
    const cutoff = new Date(DEC8 - 7 * 86_400_000).toISOString()
    assert.equal(toPostgrest(orderViewQuery('todo', DEC8)!),
        `and(status.eq.paid,fulfillment_status.is.null),and(status.eq.paid,fulfillment_status.neq.fulfilled),and(status.eq.pending,created_at.gt.${cutoff})`)
    assert.equal(toPostgrest(orderViewQuery('done', DEC8)!),
        `status.not.in.(paid,pending),and(status.eq.paid,fulfillment_status.eq.fulfilled),and(status.eq.pending,created_at.lte.${cutoff})`)
    assert.equal(toPostgrest(orderViewQuery('paid', DEC8)!), 'status.eq.paid,fulfillment_status.eq.paid')
})

test('todo groups: oldest first, split by stage', () => {
    const a1 = o({ created_at: daysAgo(1) }), a3 = o({ created_at: daysAgo(3) }), a2 = o({ created_at: daysAgo(2) })
    const p = o({ status: 'paid' }), done = o({ status: 'paid', fulfillment_status: 'fulfilled' })
    const g = todoGroups([a1, p, a3, done, a2], DEC8)
    assert.deepEqual(g.awaiting, [a3, a2, a1])
    assert.deepEqual(g.toDeliver, [p])
})

test('sentence: no zeros', () => {
    const H = { awaiting: '#a', toDeliver: '#d' }
    assert.equal(joinParts(ordersSentence({ awaiting: 2, toDeliver: 3 }, H)), '3 to deliver and 2 waiting for payment.')
    assert.equal(joinParts(ordersSentence({ awaiting: 0, toDeliver: 1 }, H)), '1 to deliver.')
    assert.equal(joinParts(ordersSentence({ awaiting: 1, toDeliver: 0 }, H)), '1 waiting for payment.')
    assert.equal(joinParts(ordersSentence({ awaiting: 0, toDeliver: 0 }, H)), 'Nothing waiting right now.')
    assert.deepEqual(ordersSentence({ awaiting: 2, toDeliver: 3 }, H)[0], { text: '3 to deliver', href: '#d' })
})

test('initialView from the URL', () => {
    assert.deepEqual(initialView({}), { tab: 'todo', filter: null, scrollTo: null, order: null })
    assert.deepEqual(initialView({ filter: 'to-fulfil' }), { tab: 'todo', filter: null, scrollTo: 'to-deliver', order: null })
    assert.deepEqual(initialView({ filter: 'pending' }), { tab: 'todo', filter: null, scrollTo: 'awaiting', order: null })
    assert.deepEqual(initialView({ filter: 'underpaid' }), { tab: 'todo', filter: 'underpaid', scrollTo: null, order: null })
    assert.deepEqual(initialView({ filter: 'to-confirm' }), { tab: 'todo', filter: 'to-confirm', scrollTo: null, order: null })
    assert.deepEqual(initialView({ filter: 'cancelled' }), { tab: 'all', filter: 'cancelled', scrollTo: null, order: null })
    assert.deepEqual(initialView({ filter: 'all' }), { tab: 'all', filter: null, scrollTo: null, order: null })
    assert.deepEqual(initialView({ filter: 'nonsense' }), { tab: 'todo', filter: null, scrollTo: null, order: null })
    assert.equal(initialView({ order: '1042', filter: 'paid' }).order, '1042', 'order wins over filter')
    assert.equal(initialView({ filter: 'paid', order: '1042' }).filter, null)
    assert.equal(initialView({ order: ['1042', 'x'] }).order, '1042')
    assert.equal(initialView({ order: '' }).order, null)
    assert.equal(initialView({ order: '  ' }).order, null)
})

test('ordersInView: one copy of each order, the view\'s rule, newest first, a linked order on top', () => {
    const r = (id: string, days: number, p: Partial<StageFacts> = {}) => ({ id, ...o({ created_at: daysAgo(days), ...p }) })
    const waiting = r('w', 1)
    const delivered = r('d', 2, { status: 'paid', fulfillment_status: 'fulfilled' })
    const old = r('old', 40, { status: 'paid', fulfillment_status: 'fulfilled' })
    const cancelled = r('c', 3, { status: 'cancelled' })
    const known = [waiting, delivered, cancelled, { ...delivered }, old]
    assert.deepEqual(ordersInView(known, 'done', DEC8).map((x) => x.id), ['d', 'c', 'old'])
    assert.deepEqual(ordersInView(known, 'done', DEC8, 'old').map((x) => x.id), ['old', 'd', 'c'])
    assert.deepEqual(ordersInView(known, 'all', DEC8).map((x) => x.id), ['w', 'd', 'c', 'old'])
    assert.deepEqual(ordersInView(known, 'cancelled', DEC8).map((x) => x.id), ['c'])
    assert.deepEqual(ordersInView([r('u', 1, { payment_status: 'underpaid' }), waiting], 'underpaid', DEC8).map((x) => x.id), ['u'])
    assert.deepEqual(ordersInView(known, 'done', DEC8, 'w').map((x) => x.id), ['d', 'c', 'old'], 'a pinned order outside the view is not added')
})

// ── Row layout: lead with what was bought, a short number, a coloured stage, two switches in the opened order.

test('orderTitle: the first item, then how many more', () => {
    assert.equal(orderTitle([{ title: 'Oraimo Nimbletype' }]), 'Oraimo Nimbletype')
    assert.equal(orderTitle([{ title: 'Sour Worms' }, { title: 'Lollipops' }]), 'Sour Worms and 1 more')
    assert.equal(orderTitle([{ title: 'Sour Worms' }, { title: 'A' }, { title: 'B' }]), 'Sour Worms and 2 more')
    assert.equal(orderTitle([]), 'Order')
})

test('shortOrderNumber: the random part of a storefront number, anything else as it is', () => {
    assert.equal(shortOrderNumber('ORD-1794397596633-5A1OE2W6N'), '5A1OE2W6N')
    assert.equal(shortOrderNumber('1042'), '1042')
    assert.equal(shortOrderNumber('WC-77'), 'WC-77')
})

test('stageTone: one colour per kind of stage', () => {
    assert.equal(stageTone(o({}), DEC8), 'waiting')
    assert.equal(stageTone(o({ status: 'paid' }), DEC8), 'deliver')
    assert.equal(stageTone(o({ status: 'paid', fulfillment_status: 'fulfilled' }), DEC8), 'done')
    assert.equal(stageTone(o({ created_at: daysAgo(9) }), DEC8), 'muted')
    assert.equal(stageTone(o({ status: 'cancelled' }), DEC8), 'stopped')
    assert.equal(stageTone(o({ status: 'refunded' }), DEC8), 'stopped')
    assert.equal(stageTone(o({ status: 'fulfilled' }), DEC8), 'muted')
})

test('switch choices: every value is one the action accepts, and the current one is the order\'s', () => {
    for (const c of PAYMENT_CHOICES) assert.ok(PAYMENT_STATUSES.includes(c.value as never), c.value)
    for (const c of DELIVERY_CHOICES) assert.ok(FULFILLMENT_STATUSES.includes(c.value as never), c.value)
    assert.deepEqual(PAYMENT_CHOICES.map((c) => c.label), ['Waiting', 'Paid', 'Refunded', 'Cancelled'])
    assert.deepEqual(DELIVERY_CHOICES.map((c) => c.label), ['Not yet', 'Partly', 'Delivered'])
    assert.equal(currentDelivery(o({ fulfillment_status: null })), 'unfulfilled')
    assert.equal(currentDelivery(o({ fulfillment_status: 'fulfilled' })), 'fulfilled')
    assert.deepEqual(choiceChange('fulfillment_status', 'fulfilled'), { field: 'fulfillment_status', value: 'fulfilled', label: 'Delivered' })
    assert.deepEqual(choiceChange('status', 'pending'), { field: 'status', value: 'pending', label: 'Waiting' })
})

test('TO_DELIVER: the shell badge counts exactly what Home and To do call "to deliver" (isToFulfil)', async () => {
    const { isToFulfil } = await import('@mcloud/merchant/order-rules')
    const { TO_DELIVER, matches } = await import('./order-logic.ts')
    for (const status of ['paid', 'pending', 'cancelled', 'refunded', 'fulfilled'])
        for (const fulfillment_status of [null, 'unfulfilled', 'partially_fulfilled', 'fulfilled']) {
            const order = o({ status, fulfillment_status })
            assert.equal(matches(TO_DELIVER, order), isToFulfil(order), JSON.stringify({ status, fulfillment_status }))
        }
})
