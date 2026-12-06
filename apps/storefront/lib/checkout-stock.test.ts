// Checkout had no quantity limit and no stock check (2026-12-04 review). Owner's decisions
// (2026-12-05): at most 100 of an item per line, and a tracked product can't be sold past the
// stock left (inventory_quantity minus orders still holding it, see seats.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { MAX_LINE_QUANTITY, lineQuantity, stockShortfall } from './checkout-stock'

test('a line holds 1 to 100', () => {
    assert.equal(MAX_LINE_QUANTITY, 100)
    assert.equal(lineQuantity(3), 3)
    assert.equal(lineQuantity(2.7), 2)
    assert.equal(lineQuantity(0), 1)
    assert.equal(lineQuantity('x'), 1)
    assert.equal(lineQuantity(100), 100)
    assert.equal(lineQuantity(101), null)
    assert.equal(lineQuantity(1e9), null)
    assert.equal(lineQuantity(Infinity), null)
})

const tracked = { id: 'p1', name: 'Ticket', track_inventory: true, inventory_quantity: 10 }

test('a tracked product sells up to the stock left, across all its lines', () => {
    assert.equal(stockShortfall([tracked], [{ productId: 'p1', quantity: 4 }, { productId: 'p1', quantity: 4 }], new Map([['p1', 2]])), null)
    assert.deepEqual(
        stockShortfall([tracked], [{ productId: 'p1', quantity: 5 }, { productId: 'p1', quantity: 4 }], new Map([['p1', 2]])),
        { productId: 'p1', name: 'Ticket', left: 8 },
    )
})

test('stock never reads below zero', () => {
    assert.deepEqual(stockShortfall([tracked], [{ productId: 'p1', quantity: 1 }], new Map([['p1', 50]])), { productId: 'p1', name: 'Ticket', left: 0 })
})

test('an untracked product is never short', () => {
    const free = { ...tracked, track_inventory: false, inventory_quantity: 0 }
    assert.equal(stockShortfall([free], [{ productId: 'p1', quantity: 100 }], new Map([['p1', 999]])), null)
})

test('the checkout route enforces both', () => {
    const src = readFileSync(path.join(import.meta.dirname, '..', 'app', 'api', 'store', '[slug]', 'checkout', 'route.ts'), 'utf8')
    assert.match(src, /lineQuantity\(line\.quantity\)/)
    assert.match(src, /stockShortfall\(/)
    assert.match(src, /countTaken\(/)
    assert.doesNotMatch(src, /Math\.max\(1, Math\.floor\(Number\(line\.quantity\)/)
})
