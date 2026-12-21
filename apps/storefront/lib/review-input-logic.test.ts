import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseReviewInput, MAX_REVIEW_BODY } from './review-input-logic'

const ok = { product_id: 'p1', rating: 4, title: ' Nice ', review_body: ' Good shoes ' }

test('a normal review is trimmed and kept', () => {
    const r = parseReviewInput(ok)
    assert.ok(r.ok)
    assert.deepEqual(r.review, { productId: 'p1', rating: 4, title: 'Nice', body: 'Good shoes' })
})

test('rating is a whole number from 1 to 5', () => {
    for (const rating of [0, 6, 2.5, '5', null, NaN]) assert.equal(parseReviewInput({ ...ok, rating }).ok, false, String(rating))
})

test('non-string text is refused instead of throwing', () => {
    assert.equal(parseReviewInput({ ...ok, review_body: 5 }).ok, false)
    assert.equal(parseReviewInput({ ...ok, title: { x: 1 } }).ok, false)
    assert.equal(parseReviewInput({ ...ok, product_id: ['p'] }).ok, false)
    assert.equal(parseReviewInput(null).ok, false)
})

test('empty title becomes null; overlong text is refused', () => {
    const r = parseReviewInput({ ...ok, title: '  ' })
    assert.ok(r.ok && r.review.title === null)
    assert.equal(parseReviewInput({ ...ok, review_body: 'x'.repeat(MAX_REVIEW_BODY + 1) }).ok, false)
})
