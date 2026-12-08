import { test } from 'node:test'
import assert from 'node:assert/strict'
import { weekSales } from './week-sales.ts'

const NOW = new Date('2026-12-07T12:00:00Z')
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString()

test('paid orders of the last 7 days', () => {
    assert.deepEqual(weekSales([
        { total: 1000, status: 'paid', created_at: daysAgo(2) },
        { total: 450, status: 'paid', created_at: daysAgo(0) },
        { total: 999, status: 'paid', created_at: daysAgo(8) },
        { total: 700, status: 'pending', created_at: daysAgo(0) },
        { total: 300, status: 'cancelled', created_at: daysAgo(1) },
    ], NOW), { total: 1450, orders: 2 })
    assert.deepEqual(weekSales([], NOW), { total: 0, orders: 0 })
})
