import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { SHOPPER_TERMS_VERSION, acceptanceRow, acceptedFromRead, hasAcceptedTerms } from './shopper-terms-logic'

const read = (p: string) => readFileSync(path.join(import.meta.dirname, '..', p), 'utf8')

test('the terms version is the one the shopper is asked to accept', () => {
    assert.equal(SHOPPER_TERMS_VERSION, '2026-12-18')
})

test('no record means the shopper has not accepted', () => {
    assert.equal(hasAcceptedTerms(null), false)
})

test('a record of the current version counts as accepted', () => {
    assert.equal(hasAcceptedTerms({ terms_version: '2026-12-18' }), true)
})

test('a record of an older version asks again', () => {
    assert.equal(hasAcceptedTerms({ terms_version: '2025-01-01' }), false)
})

test('the acceptance row comes from the session identity, email lowercased', () => {
    assert.deepEqual(acceptanceRow({ userId: 'user_1', email: 'Jane@X.co' }, 'store-a'), {
        user_id: 'user_1',
        email: 'jane@x.co',
        terms_version: '2026-12-18',
        store_id: 'store-a',
    })
})

test('getStoreCustomer checks the terms before it touches customers', () => {
    const src = read('lib/customer-auth.ts')
    const fn = src.slice(src.indexOf('export async function getStoreCustomer'))
    const gate = fn.indexOf('shopperHasAcceptedTerms(session.userId)')
    assert.ok(gate !== -1, 'getStoreCustomer must call shopperHasAcceptedTerms(session.userId)')
    assert.ok(gate < fn.indexOf(".from('customers')"), 'the terms check must come before the customers lookup')
})

test('recording acceptance is idempotent per identity', () => {
    const src = read('lib/shopper-terms.ts')
    assert.match(src, /\.upsert\(/)
    assert.match(src, /onConflict: 'user_id'/)
})

test('the terms route is public with a reason, session-read and JSON-only', () => {
    const src = read('app/api/store/[slug]/auth/terms/route.ts')
    assert.match(src, /^\/\/ @route-kind: public — /)
    assert.match(src, /getShopperSession\(\)/)
    assert.match(src, /isJsonRequest\(/)
})

test('a failed read of the terms record is an error, not "not accepted"', () => {
    assert.throws(() => acceptedFromRead({ data: null, error: { message: 'relation does not exist' } }), /terms/)
})

test('a successful read decides from the record', () => {
    assert.equal(acceptedFromRead({ data: { terms_version: '2026-12-18' }, error: null }), true)
    assert.equal(acceptedFromRead({ data: null, error: null }), false)
})
