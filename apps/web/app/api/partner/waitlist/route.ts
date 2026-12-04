// @route-kind: partner
// POST /api/partner/waitlist  { email, product, wantsUpdates? }   (header: x-partner-secret)
// Partner (spiritb.uk) counterpart for the ecosystem waitlist. Records the email per product and
// sends a confirmation via Resend, only for a new signup: a repeat updates the preference and
// sends nothing, so an address gets at most one email per product however often it is submitted.
import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@mcloud/db/server'
import { SPIRITBULB_FROM, sendEmail } from '@mcloud/mail'
import { waitlistEmail } from '@mcloud/mail/templates'
import { fail, requirePartnerSecret } from '../_lib'
import { waitlistInsertOutcome } from './waitlist-logic'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const KNOWN_PRODUCTS = new Set(['mcloud', 'reach', 'tufike', 'nuru'])

const PRODUCT_LABEL: Record<string, string> = {
    mcloud: 'Menengai Cloud',
    reach: 'Reach',
    tufike: 'Tufike',
    nuru: 'Nuru',
}

export async function POST(req: NextRequest) {
    const denied = requirePartnerSecret(req)
    if (denied) return denied

    let body: { email?: unknown; product?: unknown; wantsUpdates?: unknown }
    try {
        body = await req.json()
    } catch {
        return fail(400, 'Invalid request body')
    }

    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    if (!EMAIL_RE.test(email)) return fail(400, 'Enter a valid email address')

    const product = typeof body.product === 'string' ? body.product.trim().toLowerCase() : ''
    if (!KNOWN_PRODUCTS.has(product)) return fail(400, 'Unknown product')

    const wantsUpdates = body.wantsUpdates !== false

    const supabase = await createClient()

    const { error: insertError } = await supabase
        .from('waitlist')
        .insert({ email, product, wants_updates: wantsUpdates })
    const outcome = waitlistInsertOutcome(insertError)
    if (outcome === 'failed') return fail(500, 'Could not join the waitlist. Please try again.')
    if (outcome === 'existing') {
        await supabase.from('waitlist').update({ wants_updates: wantsUpdates }).eq('email', email).eq('product', product)
        return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
    }

    // Best-effort confirmation — a failed email shouldn't undo the signup.
    await sendEmail({
        from: SPIRITBULB_FROM,
        to: email,
        ...waitlistEmail({ productLabel: PRODUCT_LABEL[product] ?? product }),
    })

    return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
}