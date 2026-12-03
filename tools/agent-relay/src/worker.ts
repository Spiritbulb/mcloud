// tools/agent-relay/src/worker.ts
// The agent relay (docs/superpowers/specs/2026-12-03-agent-relay-design.md). Agents dial in on
// `GET /v1/connect`; the platform sends `POST /v1/servers/<id>/request` and, when it removes a server,
// `POST /v1/servers/<id>/disconnect`. Each goes to the Durable Object named by the (lowercased) server
// id, which holds that agent's socket. gateRequest refuses junk before any object is touched.
import { MAX_REQUEST_BYTES, gateRequest } from './relay-logic'
import type { Env } from './server-relay'

export { ServerRelay } from './server-relay'

function json(status: number, body: Record<string, unknown>): Response {
  return Response.json(body, { status })
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const gate = gateRequest(request.method, new URL(request.url).pathname, request.headers, env.RELAY_SECRET, Date.now())
    if (gate.kind === 'answer') return json(gate.answer.status, gate.answer.body)
    const stub = env.SERVERS.get(env.SERVERS.idFromName(gate.serverId))
    switch (gate.kind) {
      case 'connect': {
        // The object reads the server id from this header: hand it the lowercased one it is named by.
        const headers = new Headers(request.headers)
        headers.set('x-mcloud-server', gate.serverId)
        return stub.fetch(new Request(request, { headers }))
      }
      case 'disconnect':
        return stub.fetch(new Request(request.url, { method: 'POST' }))
      case 'request': {
        const declared = Number(request.headers.get('content-length') ?? '0')
        if (declared > MAX_REQUEST_BYTES) return json(413, { code: 'too_large' })
        const body = await request.arrayBuffer()
        if (body.byteLength > MAX_REQUEST_BYTES) return json(413, { code: 'too_large' })
        return stub.fetch(new Request(request.url, { method: 'POST', body, headers: { 'content-type': 'application/json' } }))
      }
    }
  },
} satisfies ExportedHandler<Env>
