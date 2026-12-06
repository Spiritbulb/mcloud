// The merchant's customer search becomes a PostgREST `or` filter. A raw search string could add
// its own filter clauses (commas, parentheses) or break the query (found in the 2026-12-04 review).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { customerSearchFilter } from './customer-search'

test('an ordinary search matches name, email and phone', () => {
    assert.equal(
        customerSearchFilter('jane'),
        'first_name.ilike.%jane%,last_name.ilike.%jane%,email.ilike.%jane%,phone.ilike.%jane%',
    )
})

test('emails and phone numbers survive', () => {
    assert.match(customerSearchFilter('jane.doe+1@mail.co.ke')!, /email\.ilike\.%jane\.doe\+1@mail\.co\.ke%/)
    assert.match(customerSearchFilter('+254 700')!, /phone\.ilike\.%\+254 700%/)
})

test('filter syntax in the search cannot add clauses', () => {
    const f = customerSearchFilter('x%,store_id.neq.0,id.gt.(0)')!
    assert.equal(f.split(',').length, 4, `extra clause in: ${f}`)
    assert.doesNotMatch(f, /[()]/)
})

test('wildcards in the search are taken literally, not as patterns', () => {
    assert.doesNotMatch(customerSearchFilter('a_b%c*')!.split(',')[0], /%.*[_*].*%|%[^%]*%[^%]*%/)
})

test('a search with nothing usable is no filter', () => {
    assert.equal(customerSearchFilter('   '), null)
    assert.equal(customerSearchFilter('(),'), null)
})
