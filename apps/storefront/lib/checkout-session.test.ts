// Checkout needs a signed-in shopper: every order belongs to a customer row of this store.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const route = readFileSync(path.join(import.meta.dirname, '..', 'app', 'api', 'store', '[slug]', 'checkout', 'route.ts'), 'utf8')
const orders = readFileSync(path.join(import.meta.dirname, 'orders.ts'), 'utf8')

test('the route is a customer route', () => {
    assert.equal(route.split('\n')[0], '// @route-kind: customer')
})

test('no session, no order: 401 before any order is created', () => {
    const gate = route.indexOf('getStoreCustomer(storeId)')
    assert.ok(gate > 0, 'calls getStoreCustomer(storeId)')
    const unauthorized = route.indexOf('status: 401', gate)
    assert.ok(unauthorized > gate, 'returns 401 after the session check')
    assert.ok(unauthorized < route.indexOf('createOrderWithPayment('), '401 comes before createOrderWithPayment(')
})

test('the shopper is not taken from the body', () => {
    assert.doesNotMatch(route, /\bguest\b/)
    assert.doesNotMatch(route, /\.email\b/)
    assert.doesNotMatch(route, /Access-Control-Allow-Origin/)
    assert.doesNotMatch(route, /export async function OPTIONS/)
})

test('orders.ts has no guest path', () => {
    assert.doesNotMatch(orders, /guestCustomerMatch/)
    assert.doesNotMatch(orders, /\.from\('customers'\)\s*\.insert\(/)
})

test('the contact backfill only fills empty fields of this store\'s row', () => {
    const updates = orders.split('.update(').slice(1)
    assert.equal(updates.length, 2, 'one conditional update per field')
    for (const u of updates) {
        const chain = u.slice(0, 220)
        assert.match(chain, /\.eq\('store_id', storeId\)/)
        assert.match(chain, /\.or\('[a-z_]+\.is\.null,/)
    }
})
