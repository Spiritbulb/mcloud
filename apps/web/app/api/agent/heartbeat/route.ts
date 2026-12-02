// @route-kind: public — agents prove themselves with the key of the certificate pinned at enrolment
// Every minute an enrolled agent posts its status, signed with its TLS key (docs/server-agent.md,
// "Heartbeat"). The platform records when it last heard from it, so the panel can tell a dead agent
// from one it cannot reach. Every failure answers the same 401.
import { NextResponse } from 'next/server'
import { parseHeartbeatBody, verifyHeartbeat } from '@mcloud/agent-protocol/heartbeat'
import { agentCertFor, recordHeartbeat } from '@/lib/server-agent/enrolment-db'
import { readBodyLimited } from '@/lib/server-agent/enrolment-logic'
import { serverBackend } from '@/lib/servers-db'

export const dynamic = 'force-dynamic'

const MAX_BODY = 4 * 1024
const unauthorized = () => NextResponse.json({ error: 'unauthorized' }, { status: 401 })

export async function POST(request: Request) {
  const declared = Number(request.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > MAX_BODY) return NextResponse.json({ error: 'invalid' }, { status: 400 })
  let text: string | null
  try {
    text = await readBodyLimited(request.body, MAX_BODY)
  } catch {
    return NextResponse.json({ error: 'invalid' }, { status: 400 })
  }
  if (text === null) return NextResponse.json({ error: 'invalid' }, { status: 400 })

  const claimed = parseHeartbeatBody(text)
  if (!claimed) return unauthorized()
  let cert: string | null
  try {
    cert = await agentCertFor(claimed.serverUuid, serverBackend())
  } catch {
    return NextResponse.json({ error: 'internal' }, { status: 500 })
  }
  if (!cert) return unauthorized()
  const result = verifyHeartbeat(
    cert,
    { timestamp: request.headers.get('x-mcloud-agent-timestamp'), signature: request.headers.get('x-mcloud-agent-signature') },
    text,
  )
  if (!result.ok) return unauthorized()
  try {
    await recordHeartbeat(result.serverUuid, result.version)
  } catch {
    return NextResponse.json({ error: 'internal' }, { status: 500 })
  }
  return NextResponse.json({ ok: true })
}
