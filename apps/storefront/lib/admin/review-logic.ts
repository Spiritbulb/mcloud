// Pure helpers for the Reviews moderation screen (no server-only imports, so the
// client can use them and node:test can run them).

import { reviewImage } from '../testimonial-reviews'

export const REVIEW_PAGE_SIZE = 20

export const REVIEW_FILTERS = ['pending', 'published', 'all'] as const
export type ReviewFilter = (typeof REVIEW_FILTERS)[number]

/** Whatever came from the client, narrowed to a filter. Unknown means the default, the queue that needs action. */
export function reviewFilterFrom(v: unknown): ReviewFilter {
    return REVIEW_FILTERS.includes(v as ReviewFilter) ? (v as ReviewFilter) : 'pending'
}

/** Inclusive row range for a 1-based page, as PostgREST `.range()` wants it. */
export function reviewRange(page: unknown): [number, number] {
    const n = typeof page === 'number' && Number.isFinite(page) ? Math.max(1, Math.floor(page)) : 1
    const from = (n - 1) * REVIEW_PAGE_SIZE
    return [from, from + REVIEW_PAGE_SIZE - 1]
}

export type ReviewerRef = { first_name: string | null; last_name: string | null; email: string | null } | null

/** "Jane Mwangi", else the email, else a placeholder. Customer rows are created with empty names, so blank is common. */
export function reviewerName(c: ReviewerRef): string {
    const full = [c?.first_name, c?.last_name].map((s) => s?.trim()).filter(Boolean).join(' ')
    return full || c?.email?.trim() || 'Customer'
}

export function ratingStars(rating: number): string {
    const r = Math.min(5, Math.max(0, Math.round(rating)))
    return '★'.repeat(r) + '☆'.repeat(5 - r)
}

/** A review the merchant adds themselves (a customer's WhatsApp message), as it is stored. */
export interface AddedReview {
    author_name: string
    author_place: string | null
    rating: number
    body: string | null
    image_url: string | null
    product_id: string | null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

/** Whatever the form sent, checked against the column limits (migrations/20261209c_review_screenshots.sql). */
export function normaliseAddedReview(input: unknown): { ok: true; value: AddedReview } | { ok: false; error: string } {
    const r = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
    const author_name = text(r.author_name)
    const author_place = text(r.author_place)
    const body = text(r.body)
    const rawImage = text(r.image_url)
    const image_url = reviewImage(rawImage)
    const product = text(r.product_id)
    if (!author_name) return { ok: false, error: 'Add the customer\'s name.' }
    if (author_name.length > 80 || author_place.length > 80) return { ok: false, error: 'Keep the name and town under 80 characters.' }
    if (typeof r.rating !== 'number' || !Number.isInteger(r.rating) || r.rating < 1 || r.rating > 5) return { ok: false, error: 'Choose 1 to 5 stars.' }
    if (rawImage && !image_url) return { ok: false, error: 'That screenshot link cannot be shown. Upload the picture instead.' }
    if (!body && !image_url) return { ok: false, error: 'Add what they said, a screenshot, or both.' }
    if (body.length > 2000) return { ok: false, error: 'Keep the review under 2,000 characters.' }
    if (product && !UUID.test(product)) return { ok: false, error: 'Choose the product again.' }
    return {
        ok: true,
        value: { author_name, author_place: author_place || null, rating: r.rating, body: body || null, image_url: image_url || null, product_id: product || null },
    }
}
