// @route-kind: public — server agents enrol with a one-time token matched by its hash
// A new server's agent posts its token and certificate once. The token is single use and expires
// after 24 h; only its SHA-256 is stored. Nothing here logs the request body (it carries the
// token). Every token problem answers the same 401 so it cannot be probed.
import { NextResponse } from 'next/server'
import type { EnrolResponse } from '@mcloud/agent-protocol/types'
import { relayUrl } from '@/lib/server-agent/relay-secret'
import { enrolServerAgent } from '@/lib/server-agent/enrolment-db'
import {
  hashEnrolToken,
  normaliseCertificate,
  parseEnrolRequest,
  platformPublicKeys,
  readBodyLimited,
} from '@/lib/server-agent/enrolment-logic'

export const dynamic = 'force-dynamic'

// A real request is about 1 KB; anything bigger is refused before it is parsed.
const MAX_BODY = 16 * 1024

export async function POST(request: Request) {
  const publicKeys = platformPublicKeys(process.env)
  if (publicKeys.length === 0) {
    return NextResponse.json({ error: 'not_configured' }, { status: 503 })
  }

  const declared = Number(request.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > MAX_BODY) {
    return NextResponse.json({ error: 'invalid' }, { status: 400 })
  }
  let body: unknown
  try {
    // Streamed with a cap: a chunked body has no content-length to check above.
    const text = await readBodyLimited(request.body, MAX_BODY)
    if (text === null) return NextResponse.json({ error: 'invalid' }, { status: 400 })
    body = JSON.parse(text)
  } catch {
    return NextResponse.json({ error: 'invalid' }, { status: 400 })
  }
  const req = parseEnrolRequest(body)
  const certPem = req ? normaliseCertificate(req.certPem) : null
  if (!req || !certPem) {
    return NextResponse.json({ error: 'invalid' }, { status: 400 })
  }

  let serverUuid: string | null
  try {
    serverUuid = await enrolServerAgent(hashEnrolToken(req.token), certPem, req.version)
  } catch {
    return NextResponse.json({ error: 'internal' }, { status: 500 })
  }
  if (!serverUuid) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })

  const relay = relayUrl()
  const res: EnrolResponse = { serverUuid, publicKeys, ...(relay ? { relayUrl: relay } : {}) }
  return NextResponse.json(res)
}
