// @route-kind: public — mobile login/token exchange: redeems a PKCE-bound ticket for the bearer token pair
// POST /api/mobile/auth/handoff/redeem  { ticket, verifier }
// The Reach app's half of "Sign in with Spiritbulb": spiritb.uk minted the ticket
// bound to sha256(verifier), and only the app that holds the verifier can redeem it.
// The ticket is consumed first, so a wrong verifier burns it and a stolen ticket
// cannot be retried. Every failure returns the same body.
import { NextResponse, type NextRequest } from 'next/server'
import { fail } from '../../../_lib'
import { redeemTicket } from '../../../../_handoff/tickets'
import { verifierMatches } from '../../../../_handoff/pkce-logic'
import { allowHandoffRedeem } from '../../../../_auth-ratelimit'

const EXPIRED = 'That link has expired. Please try again.'

export async function POST(req: NextRequest) {
    const ip =
        req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
        req.headers.get('x-real-ip') ||
        'unknown'
    if (!allowHandoffRedeem(ip)) {
        return fail(429, 'Too many attempts. Please wait a few minutes and try again.')
    }

    let body: { ticket?: unknown; verifier?: unknown }
    try {
        body = await req.json()
    } catch {
        return fail(400, EXPIRED)
    }

    const ticket = typeof body.ticket === 'string' ? body.ticket : ''
    const verifier = typeof body.verifier === 'string' ? body.verifier : ''
    if (!ticket || !verifier) return fail(400, EXPIRED)

    const result = await redeemTicket(ticket)
    if (!result || !result.codeChallenge || !verifierMatches(verifier, result.codeChallenge)) {
        return fail(400, EXPIRED)
    }

    return NextResponse.json(
        { accessToken: result.tokens.accessToken, refreshToken: result.tokens.refreshToken },
        { headers: { 'Cache-Control': 'no-store' } },
    )
}
