// @route-kind: public — shoppers leave an email or WhatsApp number in a store's Sign-up section without an account
// POST /api/store/[slug]/signup { kind: 'email' | 'whatsapp', value }
//
// Writes one row to store_signups for the store named in the URL, and nothing else. The value is
// normalised and checked (lib/signup-logic.ts), each store and address may sign up 5 times in 10
// minutes, and the same contact twice is one row. The answer never says whether the contact was
// already on the list.
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@mcloud/db/server'
import { allowSignup, isJsonRequest, isSignupKind, normaliseSignup } from '@/lib/signup-logic'

export async function POST(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params
    if (!isJsonRequest(request.headers.get('content-type'))) return NextResponse.json({ error: 'Send JSON' }, { status: 415 })
    let body: unknown
    try {
        body = await request.json()
    } catch {
        return NextResponse.json({ error: 'Send JSON' }, { status: 400 })
    }
    const { kind, value } = (body && typeof body === 'object' ? body : {}) as { kind?: unknown; value?: unknown }
    if (!isSignupKind(kind)) return NextResponse.json({ error: 'Unknown sign-up' }, { status: 400 })
    const clean = normaliseSignup(kind, value)
    if (!clean) {
        return NextResponse.json({ error: kind === 'email' ? 'Enter a valid email address.' : 'Enter a valid WhatsApp number.' }, { status: 422 })
    }

    // Service role: the table has no policies. Scoped to the one store this URL names.
    const supabase = await createClient()
    const { data: store } = await supabase.from('stores').select('id, is_active').eq('slug', slug).maybeSingle()
    if (!store || !store.is_active) return NextResponse.json({ error: 'Not Found' }, { status: 404 })

    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || 'unknown'
    if (!allowSignup(store.id, ip)) return NextResponse.json({ error: 'Too many sign-ups. Try again in a few minutes.' }, { status: 429 })

    // store_signups is newer than the generated types.
    const { error } = await (supabase as unknown as { from: (t: string) => { upsert: (row: object, o: object) => Promise<{ error: unknown }> } })
        .from('store_signups')
        .upsert({ store_id: store.id, kind, value: clean }, { onConflict: 'store_id,kind,value', ignoreDuplicates: true })
    if (error) {
        console.error('[signup] insert failed', (error as { message?: string }).message)
        return NextResponse.json({ error: 'Could not sign you up. Try again.' }, { status: 500 })
    }
    return NextResponse.json({ ok: true })
}
