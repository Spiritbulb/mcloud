// @route-kind: relay
// The agent relay Worker asks for the certificate pinned at an agent's enrolment, to check the
// signature on its connect (docs/server-agent.md); certAnswerFor decides. `404 removed` (no row, or a
// cloud server that is gone) makes the relay answer the agent 410, which stops it for good; every
// other answer is a retryable refusal there.
import { NextResponse } from 'next/server'
import { relayCertFor } from '@/lib/server-agent/enrolment-db'
import { requireRelaySecret } from '@/lib/server-agent/relay-secret'
import { serverBackend } from '@/lib/servers-db'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(request: Request) {
  if (!requireRelaySecret(request)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const server = new URL(request.url).searchParams.get('server')
  if (!server || !UUID.test(server)) return NextResponse.json({ code: 'invalid' }, { status: 400 })
  try {
    const found = await relayCertFor(server, serverBackend())
    if (found.status === 'removed') return NextResponse.json({ code: 'removed' }, { status: 404 })
    if (found.status === 'not_enrolled') return NextResponse.json({ code: 'not_enrolled' }, { status: 409 })
    return NextResponse.json({ certPem: found.certPem })
  } catch {
    return NextResponse.json({ error: 'internal' }, { status: 500 })
  }
}
