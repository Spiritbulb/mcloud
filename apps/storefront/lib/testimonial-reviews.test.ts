import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pageWantsReviews, publicReviewerName, reviewImage, toTestimonials, type TestimonialRow } from './testimonial-reviews.ts'

const row = (over: Partial<TestimonialRow> = {}): TestimonialRow => ({
    rating: 5, title: null, body: 'Lovely sweets', author_name: null, author_place: null, image_url: null,
    customer: { first_name: 'Jane', last_name: 'Mwangi' },
    ...over,
})

test('a reviewer is shown by first name and initial, never more', () => {
    assert.equal(publicReviewerName(row()), 'Jane M.')
    assert.equal(publicReviewerName(row({ customer: { first_name: ' Jane ', last_name: '' } })), 'Jane')
    assert.equal(publicReviewerName(row({ customer: { first_name: '', last_name: '' } })), 'A customer')
    assert.equal(publicReviewerName(row({ customer: null })), 'A customer')
})

test('a name the merchant typed wins over the customer account', () => {
    assert.equal(publicReviewerName(row({ author_name: ' Achieng ' })), 'Achieng')
    assert.equal(publicReviewerName(row({ author_name: '   ' })), 'Jane M.')
})

test('screenshots are uploaded media or http(s) links only', () => {
    assert.equal(reviewImage('/api/media/store-assets/s1/reviews/a.png'), '/api/media/store-assets/s1/reviews/a.png')
    assert.equal(reviewImage('https://cdn.example.com/a.jpg'), 'https://cdn.example.com/a.jpg')
    assert.equal(reviewImage('http://localhost:3001/api/media/store-assets/s1/reviews/a.png'), 'http://localhost:3001/api/media/store-assets/s1/reviews/a.png')
    assert.equal(reviewImage('javascript:alert(1)'), '')
    assert.equal(reviewImage('data:image/png;base64,AAAA'), '')
    assert.equal(reviewImage('//evil.example/a.png'), '')
    assert.equal(reviewImage(null), '')
})

test('testimonials carry the quote, name, town, whole stars and screenshot', () => {
    const [t] = toTestimonials([row({ rating: 4, author_place: 'Nakuru', image_url: '/api/media/x.png' })], 12)
    assert.deepEqual(t, { text: 'Lovely sweets', title: 'Jane M.', place: 'Nakuru', stars: 4, image: '/api/media/x.png' })
})

test('the review title stands in for an empty body', () => {
    const [t] = toTestimonials([row({ body: '  ', title: 'Best candy in town' })], 12)
    assert.equal(t.text, 'Best candy in town')
})

test('a screenshot alone is a testimonial; nothing at all is not', () => {
    const out = toTestimonials([
        row({ body: null, image_url: '/api/media/chat.png' }),
        row({ body: null, image_url: null }),
        row({ body: '', image_url: 'javascript:x' }),
    ], 12)
    assert.equal(out.length, 1)
    assert.equal(out[0].text, '')
})

test('stars are clamped whole numbers', () => {
    assert.equal(toTestimonials([row({ rating: 9 })], 12)[0].stars, 5)
    assert.equal(toTestimonials([row({ rating: 3.6 })], 12)[0].stars, 4)
    assert.equal(toTestimonials([row({ rating: 0 })], 12)[0].stars, 1)
})

test('at most `max` testimonials', () => {
    assert.equal(toTestimonials(Array.from({ length: 20 }, () => row()), 6).length, 6)
})

test('reviews are fetched only for pages with a Testimonials section', () => {
    assert.equal(pageWantsReviews([{ type: 'hero' }, { type: 'testimonials' }]), true)
    assert.equal(pageWantsReviews([{ type: 'hero' }]), false)
    assert.equal(pageWantsReviews([]), false)
})
