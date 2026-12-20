// Who an order belongs to. A signed-in shopper orders as themselves. Without a session, the store must
// allow guest checkout and the guest must give an email; a guest's email never changes an existing row.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const route = readFileSync(path.join(import.meta.dirname, '..', 'app', 'api', 'store', '[slug]', 'checkout', 'route.ts'), 'utf8')
const orders = readFileSync(path.join(import.meta.dirname, 'orders.ts'), 'utf8')

test('the route is public with a reason, and same-origin only', () => {
    assert.match(route.split('\n')[0], /^\/\/ @route-kind: public — .*guest checkout/)
    assert.doesNotMatch(route, /Access-Control-Allow-Origin/)
    assert.doesNotMatch(route, /export async function OPTIONS/)
})

test('the session is checked first, and a guest needs the store setting and an email, before any order', () => {
    const gate = route.indexOf('getStoreCustomer(storeId)')
    assert.ok(gate > 0, 'calls getStoreCustomer(storeId)')
    const allowed = route.indexOf('guestCheckoutAllowed(', gate)
    const unauthorized = route.indexOf('status: 401', gate)
    const email = route.indexOf('parseGuestEmail(', gate)
    const create = route.indexOf('createOrderWithPayment(')
    assert.ok(allowed > gate && unauthorized > allowed, '401 when the store does not allow guests')
    assert.ok(email > unauthorized, 'the guest email is checked')
    assert.ok(create > email, 'all before createOrderWithPayment(')
})

test('a signed-in shopper is never taken from the body', () => {
    // The only identity the body can carry is the guest email, read only when there is no session.
    assert.match(route, /if \(customer\) \{\s*buyer = \{ customer \}/)
    assert.doesNotMatch(route, /body\.customer|customerId/)
})

test('a guest is matched by email only and an existing row is used as it is', () => {
    const guest = orders.slice(orders.indexOf('async function guestCustomer('))
    assert.match(guest, /\.ilike\('email', exactIlike\(email\)\)/)
    assert.doesNotMatch(guest, /mpesa_phone'?, /, 'no lookup by phone')
    assert.doesNotMatch(guest, /\.update\(/, 'never updates an existing row')
})

test('the contact and name backfill only fills empty fields of the signed-in shopper\'s row', () => {
    const updates = orders.split('.update(').slice(1)
    assert.equal(updates.length, 3, 'one conditional update per field: phone, WhatsApp, name')
    for (const u of updates) {
        const chain = u.slice(0, 220)
        assert.match(chain, /\.eq\('store_id', storeId\)/)
        assert.match(chain, /\.or\('[a-z_]+\.is\.null,/)
    }
})

test('guest orders are rate limited per IP, counting only new ones', () => {
    const blocked = route.indexOf('guestOrderBlocked(ip)')
    assert.ok(blocked > route.indexOf('parseGuestEmail('), 'checked for guests')
    assert.ok(blocked < route.indexOf('createOrderWithPayment('), 'before the order is created')
    assert.match(route, /if \('guestEmail' in buyer && result\.created\) recordGuestOrder\(ip\)/)
})
