import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ratingStars, reviewFilterFrom, reviewRange, reviewerName, REVIEW_PAGE_SIZE } from './review-logic.ts'

test('filter defaults to the pending queue', () => {
    assert.equal(reviewFilterFrom(undefined), 'pending')
    assert.equal(reviewFilterFrom('published'), 'published')
    assert.equal(reviewFilterFrom('all'), 'all')
    assert.equal(reviewFilterFrom("all'; drop table"), 'pending')
})

test('range is 1-based, inclusive and tolerant of junk', () => {
    assert.deepEqual(reviewRange(1), [0, REVIEW_PAGE_SIZE - 1])
    assert.deepEqual(reviewRange(3), [2 * REVIEW_PAGE_SIZE, 3 * REVIEW_PAGE_SIZE - 1])
    assert.deepEqual(reviewRange(0), reviewRange(1))
    assert.deepEqual(reviewRange(-4), reviewRange(1))
    assert.deepEqual(reviewRange('2'), reviewRange(1))
    assert.deepEqual(reviewRange(NaN), reviewRange(1))
})

test('reviewer name falls back from name to email to placeholder', () => {
    assert.equal(reviewerName({ first_name: 'Jane', last_name: 'Mwangi', email: 'j@x.co' }), 'Jane Mwangi')
    assert.equal(reviewerName({ first_name: '', last_name: '', email: 'j@x.co' }), 'j@x.co')
    assert.equal(reviewerName({ first_name: ' Jane ', last_name: null, email: null }), 'Jane')
    assert.equal(reviewerName(null), 'Customer')
})

test('stars clamp to 0-5', () => {
    assert.equal(ratingStars(4), '★★★★☆')
    assert.equal(ratingStars(9), '★★★★★')
    assert.equal(ratingStars(-1), '☆☆☆☆☆')
})

import { normaliseAddedReview } from './review-logic.ts'

test('an added review needs a name, a rating and a quote or screenshot', () => {
    const ok = normaliseAddedReview({ author_name: ' Achieng ', author_place: ' Nakuru ', rating: 5, body: ' Loved it ', image_url: '/api/media/store-assets/s1/reviews/a.png', product_id: '' })
    assert.deepEqual(ok, { ok: true, value: { author_name: 'Achieng', author_place: 'Nakuru', rating: 5, body: 'Loved it', image_url: '/api/media/store-assets/s1/reviews/a.png', product_id: null } })
    assert.equal(normaliseAddedReview({ author_name: '', rating: 5, body: 'x' }).ok, false)
    assert.equal(normaliseAddedReview({ author_name: 'A', rating: 0, body: 'x' }).ok, false)
    assert.equal(normaliseAddedReview({ author_name: 'A', rating: 2.5, body: 'x' }).ok, false)
    assert.equal(normaliseAddedReview({ author_name: 'A', rating: 5, body: ' ', image_url: '' }).ok, false)
    const shotOnly = normaliseAddedReview({ author_name: 'A', rating: 4, image_url: 'https://cdn.example.com/chat.jpg' })
    assert.ok(shotOnly.ok && shotOnly.value.body === null)
})

test('an added review keeps only a usable screenshot link and product id', () => {
    assert.equal(normaliseAddedReview({ author_name: 'A', rating: 5, body: 'x', image_url: 'javascript:alert(1)' }).ok, false)
    assert.equal(normaliseAddedReview({ author_name: 'A', rating: 5, body: 'x', image_url: 'data:image/png;base64,AA' }).ok, false)
    assert.equal(normaliseAddedReview({ author_name: 'A', rating: 5, body: 'x', product_id: "1; drop" }).ok, false)
    const p = normaliseAddedReview({ author_name: 'A', rating: 5, body: 'x', product_id: '6f1c2a34-1b2c-4d5e-8f90-123456789abc' })
    assert.ok(p.ok && p.value.product_id === '6f1c2a34-1b2c-4d5e-8f90-123456789abc')
})

test('an added review is held to the column limits', () => {
    assert.equal(normaliseAddedReview({ author_name: 'A'.repeat(81), rating: 5, body: 'x' }).ok, false)
    assert.equal(normaliseAddedReview({ author_name: 'A', author_place: 'P'.repeat(81), rating: 5, body: 'x' }).ok, false)
    assert.equal(normaliseAddedReview({ author_name: 'A', rating: 5, body: 'x'.repeat(2001) }).ok, false)
    assert.equal(normaliseAddedReview(null).ok, false)
})
