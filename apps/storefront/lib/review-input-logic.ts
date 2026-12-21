// What a shopper's review must look like before it is stored. Pure, no I/O.

export const MAX_REVIEW_TITLE = 200
export const MAX_REVIEW_BODY = 5000

export type ReviewInput = { productId: string; rating: number; title: string | null; body: string }

export function parseReviewInput(raw: unknown): { ok: true; review: ReviewInput } | { ok: false; error: string } {
    const b = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
    const { product_id, rating, title, review_body } = b
    if (typeof product_id !== 'string' || !product_id || product_id.length > 64) return { ok: false, error: 'Missing product' }
    if (typeof rating !== 'number' || !Number.isInteger(rating) || rating < 1 || rating > 5) {
        return { ok: false, error: 'Rating must be a whole number from 1 to 5' }
    }
    if (typeof review_body !== 'string' || !review_body.trim()) return { ok: false, error: 'Write a few words for your review' }
    if (review_body.length > MAX_REVIEW_BODY) return { ok: false, error: `Keep the review under ${MAX_REVIEW_BODY} characters` }
    if (title != null && typeof title !== 'string') return { ok: false, error: 'Invalid title' }
    if (typeof title === 'string' && title.length > MAX_REVIEW_TITLE) return { ok: false, error: `Keep the title under ${MAX_REVIEW_TITLE} characters` }
    return { ok: true, review: { productId: product_id, rating, title: title?.trim() || null, body: review_body.trim() } }
}
