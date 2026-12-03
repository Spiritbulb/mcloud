// tools/agent-relay/src/worker.ts
// The agent relay (docs/superpowers/specs/2026-12-03-agent-relay-design.md). Agents dial in on
// `GET /v1/connect`; the platform sends `POST /v1/servers/<id>/request`. Both go to the Durable Object
// named by the server id, which holds that agent's socket.
import { MAX_REQUEST_BYTES, isUuid, routeRequest, secretMatches } from './relay-logic'
import type { Env } from './server-relay'

export { ServerRelay } from './server-relay'

function json(status: number, body: Record<string, unknown>): Response {
  return Response.json(body, { status })
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const route = routeRequest(request.method, new URL(request.url).pathname)
    switch (route.kind) {
      case 'not_found':
        return json(404, { code: 'not_found' })
      case 'method_not_allowed':
        return json(405, { code: 'method_not_allowed' })
      case 'bad_server':
        return json(400, { code: 'invalid' })
      case 'connect': {
        if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return json(426, { code: 'upgrade_required' })
        const serverId = request.headers.get('x-mcloud-server')
        if (!isUuid(serverId)) return json(400, { code: 'invalid' })
        return env.SERVERS.get(env.SERVERS.idFromName(serverId.toLowerCase())).fetch(request)
      }
      case 'request': {
        if (!secretMatches(request.headers.get('x-relay-secret'), env.RELAY_SECRET)) return json(401, { code: 'unauthorized' })
        const declared = Number(request.headers.get('content-length') ?? '0')
        if (declared > MAX_REQUEST_BYTES) return json(413, { code: 'too_large' })
        const body = await request.arrayBuffer()
        if (body.byteLength > MAX_REQUEST_BYTES) return json(413, { code: 'too_large' })
        const stub = env.SERVERS.get(env.SERVERS.idFromName(route.serverId.toLowerCase()))
        return stub.fetch(new Request(request.url, { method: 'POST', body, headers: { 'content-type': 'application/json' } }))
      }
    }
  },
} satisfies ExportedHandler<Env>
