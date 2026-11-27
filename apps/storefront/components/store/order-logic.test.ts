import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FULFILLMENT_STATUSES, PAYMENT_STATUSES, filterCounts, filterOrders, formatMoney, itemCount, orderStats, parseOrderFilter, statusLabel } from './order-logic.ts'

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

test('revenue counts paid orders only, and copes with totals stored as text', () => {
    assert.deepEqual(orderStats(ORDERS), { total: 5, pending: 2, paid: 2, revenue: 521 })
    assert.deepEqual(orderStats([]), { total: 0, pending: 0, paid: 0, revenue: 0 })
})

test('tab counts line up with the filters', () => {
    assert.deepEqual(filterCounts(ORDERS), { all: 5, 'to-fulfil': 0, 'to-confirm': 0, underpaid: 0, pending: 2, paid: 2, fulfilled: 2, cancelled: 1 })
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
    { id: 'sale', status: 'paid', fulfillment_status: 'unfulfilled', total: 1, is_donation: null, payment_status: 'completed', created_at: ago(5 * HOUR) },
    { id: 'donation', status: 'paid', fulfillment_status: 'unfulfilled', total: 1, is_donation: 'true', payment_status: 'completed', created_at: ago(5 * HOUR) },
    { id: 'done', status: 'paid', fulfillment_status: 'fulfilled', total: 1, is_donation: null, payment_status: 'completed', created_at: ago(5 * HOUR) },
    { id: 'recent', status: 'pending', fulfillment_status: 'unfulfilled', total: 1, is_donation: null, payment_status: 'failed', created_at: ago(2 * HOUR) },
    { id: 'old', status: 'pending', fulfillment_status: 'unfulfilled', total: 1, is_donation: null, payment_status: 'failed', created_at: ago(72 * HOUR) },
    { id: 'short', status: 'pending', fulfillment_status: 'unfulfilled', total: 1, is_donation: null, payment_status: 'underpaid', created_at: ago(30 * 60_000) },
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
    assert.deepEqual(filterOrders(FACTS, 'paid').map((o) => o.id), ['sale', 'donation', 'done'])
})

test('labels and counts cover the new filters', () => {
    assert.equal(statusLabel('to-fulfil'), 'To fulfil')
    assert.equal(statusLabel('to-confirm'), 'To confirm')
    assert.equal(statusLabel('underpaid'), 'Underpaid')
    const counts = filterCounts(FACTS, NOW)
    assert.equal(counts['to-fulfil'], 1)
    assert.equal(counts['to-confirm'], 1)
    assert.equal(counts.underpaid, 1)
})
