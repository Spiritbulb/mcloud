// The Testimonials section shows the store's own published reviews (Store → Reviews), not copy
// typed into the section: shoppers' reviews and the ones the merchant adds from a WhatsApp
// message, with its screenshot. Visitors see a reviewer's first name and initial, never more.

import type { createPublicClient } from '@mcloud/db/server'

type SupabaseClient = ReturnType<typeof createPublicClient>

/** The most a Testimonials section shows. */
export const MAX_TESTIMONIALS = 12

export interface TestimonialRow {
    rating: number
    title: string | null
    body: string | null
    author_name: string | null
    author_place: string | null
    image_url: string | null
    customer: { first_name: string | null; last_name: string | null } | null
}

/** What testimonials.liquid reads for each one. */
export interface Testimonial {
    text: string
    title: string
    place: string
    stars: number
    image: string
}

const trim = (s: unknown) => (typeof s === 'string' ? s.trim() : '')

/** The name typed with the review, else "Jane M." from the customer account, else "A customer". */
export function publicReviewerName(r: Pick<TestimonialRow, 'author_name' | 'customer'>): string {
    const typed = trim(r.author_name)
    if (typed) return typed
    const first = trim(r.customer?.first_name)
    const initial = trim(r.customer?.last_name).charAt(0)
    if (!first) return 'A customer'
    return initial ? `${first} ${initial.toUpperCase()}.` : first
}

/** A screenshot URL fit for an <img src>: an /api/media/ path or an http(s) link (uploads come back absolute). Anything else is ''. */
export function reviewImage(raw: unknown): string {
    const s = trim(raw)
    if (s.startsWith('/api/media/') && !/[\s\\]/.test(s)) return s
    return /^https?:\/\/[^\s/\\]+[^\s\\]*$/i.test(s) ? s : ''
}

export function toTestimonials(rows: TestimonialRow[], max: number): Testimonial[] {
    const out: Testimonial[] = []
    for (const r of rows) {
        if (out.length >= max) break
        const text = trim(r.body) || trim(r.title)
        const image = reviewImage(r.image_url)
        if (!text && !image) continue
        out.push({
            text,
            title: publicReviewerName(r),
            place: trim(r.author_place),
            stars: Math.min(5, Math.max(1, Math.round(Number(r.rating) || 0))),
            image,
        })
    }
    return out
}

export function pageWantsReviews(sections: readonly { type: string }[]): boolean {
    return sections.some((s) => s.type === 'testimonials')
}

/**
 * The newest published reviews of a store, for pages that have a Testimonials section (none
 * otherwise: no query). Never throws: a failed read shows an empty section, not a broken page.
 */
export async function testimonialsFor(
    supabase: SupabaseClient,
    storeId: string,
    sections: readonly { type: string }[],
): Promise<Testimonial[]> {
    if (!pageWantsReviews(sections)) return []
    const { data, error } = await supabase
        .from('product_reviews')
        .select('rating, title, body, author_name, author_place, image_url, customer:customers(first_name, last_name)')
        .eq('store_id', storeId)
        .eq('is_published', true)
        .order('created_at', { ascending: false })
        .limit(MAX_TESTIMONIALS * 2)
    if (error || !data) return []
    return toTestimonials(data as unknown as TestimonialRow[], MAX_TESTIMONIALS)
}
