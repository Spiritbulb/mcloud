// @route-kind: public — agents prove themselves with the key of the certificate pinned at enrolment
// Every minute an enrolled agent posts its status, signed with its TLS key (docs/server-agent.md,
// "Heartbeat"). The platform records when it last heard from it, so the panel can tell a dead agent
// from one it cannot reach, and answers an older agent with a signed update offer. Every failure
// answers the same 401.
import { NextResponse } from 'next/server'
import { parseHeartbeatBody, verifyHeartbeat } from '@mcloud/agent-protocol/heartbeat'
import { agentCertFor, recordHeartbeat } from '@/lib/server-agent/enrolment-db'
import { readBodyLimited } from '@/lib/server-agent/enrolment-logic'
import { serverBackend } from '@/lib/servers-db'
import { signUpdateOffer } from '@mcloud/agent-protocol/update-offer'
import { AGENT_RELEASE } from '@/lib/server-agent/agent-cloud-init'
import { updateToOffer } from '@/lib/server-agent/update-logic'
import { loadSigningKey } from '@/lib/server-agent'
import { relayUrl } from '@/lib/server-agent/relay-secret'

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
  // An older agent that can update itself is offered the pinned release, signed with the platform
  // key; it verifies the signature before installing (docs/server-agent.md, "Self-update").
  const relay = relayUrl()
  const release = updateToOffer(result, AGENT_RELEASE)
  if (release) {
    try {
      return NextResponse.json({ ok: true, update: signUpdateOffer(loadSigningKey(), result.serverUuid, release), ...(relay ? { relayUrl: relay } : {}) })
    } catch {
      // no usable platform key: no offer
    }
  }
  return NextResponse.json({ ok: true, ...(relay ? { relayUrl: relay } : {}) })
}
