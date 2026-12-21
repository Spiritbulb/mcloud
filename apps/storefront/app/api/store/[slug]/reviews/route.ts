// @route-kind: customer
// GET lists published reviews (public). POST resolves the reviewer from the VERIFIED session, never the body.
// app/api/store/[slug]/reviews/route.ts
import { createClient } from '@mcloud/db/server'
import { NextRequest, NextResponse } from 'next/server'
import { getStoreCustomer } from '@/lib/customer-auth'
import { parseReviewInput } from '@/lib/review-input-logic'

export async function GET(
    req: NextRequest,
    { params }: { params: Promise<{ slug: string }> }
) {
    const { slug } = await params
    const { searchParams } = new URL(req.url)
    const productId = searchParams.get('product_id')

    if (!productId) return NextResponse.json({ error: 'product_id required' }, { status: 400 })

    const supabase = await createClient()

    const { data: store } = await supabase
        .from('stores')
        .select('id')
        .eq('slug', slug)
        .eq('is_active', true)
        .single()

    if (!store) return NextResponse.json({ error: 'Store not found' }, { status: 404 })

    const { data: reviews, error } = await supabase
        .from('product_reviews')
        .select(`
            id, rating, title, body, is_verified_purchase,
            helpful_count, created_at, author_name, author_place, image_url,
            customer:customers(first_name, last_name)
        `)
        .eq('product_id', productId)
        .eq('store_id', store.id)
        .eq('is_published', true)
        .order('created_at', { ascending: false })

    if (error) {
        console.error('reviews GET failed', error.code, error.message)
        return NextResponse.json({ error: 'Could not load reviews' }, { status: 500 })
    }

    return NextResponse.json({ reviews })
}

export async function POST(
    req: NextRequest,
    { params }: { params: Promise<{ slug: string }> }
) {
    const { slug } = await params
    const parsed = parseReviewInput(await req.json().catch(() => null))
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
    const { productId: product_id, rating, title, body: reviewBody } = parsed.review

    const supabase = await createClient()

    const { data: store } = await supabase
        .from('stores')
        .select('id')
        .eq('slug', slug)
        .eq('is_active', true)
        .single()

    if (!store) return NextResponse.json({ error: 'Store not found' }, { status: 404 })

    // customers.id for this store, from the verified session (not the request body)
    // A failed read (e.g. of the terms record) is a server problem, not a signed-out shopper.
    let customer: Awaited<ReturnType<typeof getStoreCustomer>>
    try {
        customer = await getStoreCustomer(store.id)
    } catch (e) {
        console.error('reviews POST: could not read the shopper', e)
        return NextResponse.json({ error: 'Could not post your review. Try again.' }, { status: 503 })
    }
    if (!customer) return NextResponse.json({ error: 'Sign in to write a review' }, { status: 401 })
    const customer_id = customer.id

    // The product must be this store's.
    const { data: product } = await supabase
        .from('products')
        .select('id')
        .eq('id', product_id)
        .eq('store_id', store.id)
        .maybeSingle()
    if (!product) return NextResponse.json({ error: 'Product not found' }, { status: 404 })

    // Duplicate check
    const { data: existing } = await supabase
        .from('product_reviews')
        .select('id')
        .eq('customer_id', customer_id)
        .eq('product_id', product_id)
        .eq('store_id', store.id)
        .maybeSingle()

    if (existing) {
        return NextResponse.json({ error: 'You have already reviewed this product' }, { status: 409 })
    }

    // Verified purchase check: a paid/fulfilled order of this customer, in this store,
    // containing the product. limit(1) because repeat buyers have several matches.
    const { data: orderItems } = await supabase
        .from('order_items')
        .select('order_id, order:orders!inner(customer_id, status, store_id)')
        .eq('product_id', product_id)
        .eq('order.customer_id', customer_id)
        .eq('order.store_id', store.id)
        .in('order.status', ['paid', 'fulfilled'])
        .limit(1)
    const orderItem = orderItems?.[0]

    const isVerifiedPurchase = !!orderItem
    const orderId = orderItem?.order_id ?? null

    const { data: review, error } = await supabase
        .from('product_reviews')
        .insert({
            store_id: store.id,
            product_id,
            customer_id,
            order_id: orderId,
            rating,
            title,
            body: reviewBody,
            is_verified_purchase: isVerifiedPurchase,
            is_published: false,   // always goes to moderation queue
        })
        .select('id, rating, title, body, is_verified_purchase, helpful_count, created_at')
        .single()

    if (error) {
        console.error('reviews POST failed', error.code, error.message)
        return NextResponse.json({ error: 'Could not post your review. Try again.' }, { status: 500 })
    }

    return NextResponse.json({ review }, { status: 201 })
}