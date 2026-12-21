import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadReachSummary, summarizeReachPayouts } from './reach-sales.ts'

const NOW = new Date('2026-12-07T12:00:00Z')
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString()

test('sold is held, released or paid out; to deliver is held; the week is by order date', () => {
    const s = summarizeReachPayouts([
        { amount_kes: 500, status: 'held', order_created_at: daysAgo(0) },
        { amount_kes: 400, status: 'released', order_created_at: daysAgo(1) },
        { amount_kes: 900, status: 'paid_out', order_created_at: daysAgo(10) },
        { amount_kes: 700, status: 'pending', order_created_at: daysAgo(0) }, // shopper never paid
    ], NOW)
    assert.deepEqual(s, { weekKes: 900, weekOrders: 2, toDeliver: 1, everSold: 3 })
})

test('nothing, and rows without an order date', () => {
    assert.deepEqual(summarizeReachPayouts([], NOW), { weekKes: 0, weekOrders: 0, toDeliver: 0, everSold: 0 })
    assert.deepEqual(
        summarizeReachPayouts([{ amount_kes: 300, status: 'released', order_created_at: null }], NOW),
        { weekKes: 0, weekOrders: 0, toDeliver: 0, everSold: 1 },
    )
    const edge = summarizeReachPayouts([{ amount_kes: 300, status: 'held', order_created_at: daysAgo(7.01) }], NOW)
    assert.equal(edge.weekOrders, 0, 'older than 7 days is not this week')
})

/** A fake PostgREST client: answers per table, records every table read and every filter. */
function fakeDb(answers: Record<string, { data: unknown; error?: unknown }>) {
    const reads: string[] = []
    const filters: [string, string, unknown][] = []
    const db = {
        from(table: string) {
            reads.push(table)
            const q = {
                select: () => q,
                eq: (col: string, v: unknown) => (filters.push([table, col, v]), q),
                in: (col: string, v: unknown) => (filters.push([table, col, v]), q),
                order: () => q,
                range: () => q,
                maybeSingle: async () => ({ data: answers[table]?.data ?? null, error: answers[table]?.error ?? null }),
                then: (res: (v: unknown) => void) => res({ data: answers[table]?.data ?? null, error: answers[table]?.error ?? null }),
            }
            return q
        },
    }
    return { db, reads, filters }
}

test('a store with no Reach vendor row reads nothing else and gets null', async () => {
    const f = fakeDb({})
    assert.equal(await loadReachSummary(f.db, 'store-1', NOW), null)
    assert.deepEqual(f.reads, ['reach_vendors'])
    assert.deepEqual(f.filters, [['reach_vendors', 'store_id', 'store-1']])
})

test('a store that never listed gets null without reading payouts', async () => {
    const f = fakeDb({ reach_vendors: { data: { id: 'v1', listed: false, listed_at: null, approval_status: 'draft', payout_phone: null, area_id: null } } })
    assert.equal(await loadReachSummary(f.db, 'store-1', NOW), null)
    assert.deepEqual(f.reads, ['reach_vendors'])
})

test('a listed store: its own payouts only, its area name, and what Home needs about the listing', async () => {
    const f = fakeDb({
        reach_vendors: { data: { id: 'v1', listed: true, listed_at: daysAgo(30), approval_status: 'approved', payout_phone: null, area_id: 'a1' } },
        reach_vendor_payouts: { data: [
            { amount_kes: 900, status: 'held', order: { created_at: daysAgo(1) } },
            { amount_kes: 100, status: 'released', order: null },
        ] },
        reach_areas: { data: { name: 'Nakuru' } },
    })
    const r = await loadReachSummary(f.db, 'store-1', NOW)
    assert.deepEqual(r, {
        weekKes: 900, weekOrders: 1, toDeliver: 1, everSold: 2,
        listed: true, approvalStatus: 'approved', payoutPhoneSet: false, areaName: 'Nakuru',
    })
    assert.ok(f.filters.some(([t, c, v]) => t === 'reach_vendor_payouts' && c === 'vendor_id' && v === 'v1'), 'scoped to the vendor')
    assert.ok(f.filters.some(([t, c, v]) => t === 'reach_vendor_payouts' && c === 'status' && JSON.stringify(v) === '["held","released","paid_out"]'))
    assert.ok(f.filters.some(([t, c, v]) => t === 'reach_vendor_payouts' && c === 'order.status' && v === 'paid'),
        'a refunded or cancelled Reach order is not a sale, whatever its payout row says')
})

test('a failed payouts read gives null, not "no Reach sales"', async () => {
    const f = fakeDb({
        reach_vendors: { data: { id: 'v1', listed: true, listed_at: daysAgo(3), approval_status: 'approved', payout_phone: '0712', area_id: null } },
        reach_vendor_payouts: { data: null, error: { message: 'timeout' } },
    })
    const original = console.error
    console.error = () => {}
    try {
        assert.equal(await loadReachSummary(f.db, 'store-1', NOW), null)
    } finally {
        console.error = original
    }
})
