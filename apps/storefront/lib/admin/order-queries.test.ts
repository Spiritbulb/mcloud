import { test } from 'node:test'
import assert from 'node:assert/strict'
import { orderViewQuery, toPostgrest } from '../../components/store/order-logic.ts'
import { ORDER_PAGE_SIZE, buildListQuery, buildOrderLookup, cursorParam, orderNumberParam, pageOf, pagedViewParam, type QueryLike } from './order-queries.ts'

// Records every builder call, in order.
function recorder() {
    const calls: unknown[][] = []
    const q = new Proxy({} as QueryLike & { calls: unknown[][] }, {
        get: (_t, name) => (name === 'calls' ? calls : (...args: unknown[]) => { calls.push([name, ...args]); return q }),
    })
    return q
}

const NOW = Date.parse('2026-12-08T12:00:00Z')

test('to do: scoped to the store, filtered, no cap', () => {
    const q = recorder()
    buildListQuery(q, { storeId: 's1', view: 'todo', now: NOW })
    assert.deepEqual(q.calls, [
        ['eq', 'store_id', 's1'],
        ['or', toPostgrest(orderViewQuery('todo', NOW)!)],
        ['order', 'created_at', { ascending: false }],
    ])
})

test('done: a page of 100 (fetching one more to know if there is another), before the cursor', () => {
    const q = recorder()
    buildListQuery(q, { storeId: 's1', view: 'done', now: NOW, before: '2026-12-01T00:00:00Z' })
    assert.deepEqual(q.calls, [
        ['eq', 'store_id', 's1'],
        ['or', toPostgrest(orderViewQuery('done', NOW)!)],
        ['lt', 'created_at', '2026-12-01T00:00:00Z'],
        ['order', 'created_at', { ascending: false }],
        ['limit', ORDER_PAGE_SIZE + 1],
    ])
    assert.equal(ORDER_PAGE_SIZE, 100)
})

test('all: no filter', () => {
    const q = recorder()
    buildListQuery(q, { storeId: 's1', view: 'all', now: NOW })
    assert.ok(!q.calls.some((c) => c[0] === 'or'))
    assert.deepEqual(q.calls[0], ['eq', 'store_id', 's1'])
})

test('one order: by number, scoped to the store', () => {
    const q = recorder()
    buildOrderLookup(q, { storeId: 's1', orderNumber: '1042' })
    assert.deepEqual(q.calls, [['eq', 'store_id', 's1'], ['eq', 'order_number', '1042'], ['limit', 1]])
})

test('order number from the browser: trimmed, bounded', () => {
    assert.equal(orderNumberParam(' 1042 '), '1042')
    assert.equal(orderNumberParam(''), null)
    assert.equal(orderNumberParam('x'.repeat(65)), null)
    assert.equal(orderNumberParam(42 as unknown as string), null)
})

test('pageOf: keeps 100 and says whether there is more', () => {
    const rows = Array.from({ length: 101 }, (_, i) => i)
    assert.deepEqual(pageOf(rows), { rows: rows.slice(0, 100), hasMore: true })
    assert.deepEqual(pageOf(rows.slice(0, 100)), { rows: rows.slice(0, 100), hasMore: false })
})

test('a view from the browser is one of the known lists, never filter syntax', () => {
    for (const v of ['done', 'all', 'paid', 'fulfilled', 'cancelled']) assert.equal(pagedViewParam(v), v)
    for (const v of ['todo', 'paid,status.eq.x', 'pending', '', 42, null, undefined]) assert.equal(pagedViewParam(v), null, String(v))
})

test('a Show more cursor from the browser is a timestamp, else no cursor is accepted', () => {
    assert.equal(cursorParam(undefined), undefined)
    assert.equal(cursorParam('2026-12-01T10:00:00.123456+00:00'), '2026-12-01T10:00:00.123456+00:00')
    assert.equal(cursorParam('2026-12-01T10:00:00Z,status.eq.x'), null)
    assert.equal(cursorParam('nonsense'), null)
    assert.equal(cursorParam(5), null)
})

test('to-deliver count: scoped to the store, the TO_DELIVER filter', async () => {
    const { TO_DELIVER } = await import('../../components/store/order-logic.ts')
    const { buildToDeliverCount } = await import('./order-queries.ts')
    const q = recorder()
    buildToDeliverCount(q, 's1')
    assert.deepEqual(q.calls, [['eq', 'store_id', 's1'], ['or', toPostgrest(TO_DELIVER)]])
})
