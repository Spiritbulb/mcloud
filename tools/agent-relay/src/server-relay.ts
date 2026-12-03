// tools/agent-relay/src/server-relay.ts
// One Durable Object per server (named by its id): holds the agent's WebSocket through the
// Hibernation API and carries the platform's requests down it. Decisions live in ./relay-logic.
import { DurableObject } from 'cloudflare:workers'
import {
  PING_FRAME,
  PONG_FRAME,
  RelayError,
  RelaySession,
  checkReplay,
  connectCredentials,
  decideConnect,
  disconnectAgent,
  errorResponse,
  interpretCertResponse,
  mayFetchCert,
  onRequest,
  readCachedCert,
  readRelayRequest,
  routeRequest,
  verifyConnectSignature,
  type CertLookup,
  type SeenConnect,
} from './relay-logic'

export type Env = {
  SERVERS: DurableObjectNamespace<ServerRelay>
  PLATFORM_ORIGIN: string
  RELAY_SECRET: string
}

/** `{ pem, fetchedAt }` (a bare PEM string in objects from before fetch times were kept). */
const CERT_KEY = 'certPem'
const SEEN_KEY = 'seenConnects'
/** Sent to an agent whose socket a newer connect replaced. */
const CLOSE_REPLACED = 4000

function json(status: number, body: Record<string, unknown>): Response {
  return Response.json(body, { status })
}

export class ServerRelay extends DurableObject<Env> {
  // Memory only: a request in flight keeps the object awake, so nothing here outlives hibernation.
  private session = new RelaySession()
  private lastCertFetchAt: number | null = null

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    // Keep-alives are answered without waking the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING_FRAME, PONG_FRAME))
  }

  // The Worker has already routed, checked the secret and lowercased the server id.
  async fetch(request: Request): Promise<Response> {
    const route = routeRequest(request.method, new URL(request.url).pathname)
    if (route.kind === 'connect') return this.acceptAgent(request, request.headers.get('x-mcloud-server') ?? '')
    if (route.kind === 'disconnect') return this.disconnect()
    return this.relay(request)
  }

  private disconnect(): Response {
    const answer = disconnectAgent(this.ctx.getWebSockets(), this.session, () => {
      this.ctx.storage.kv.delete(CERT_KEY)
      // The agent reconnects at once; let that connect ask the platform rather than hit the throttle.
      this.lastCertFetchAt = null
    })
    return new Response(null, { status: answer.status })
  }

  private async acceptAgent(request: Request, serverId: string): Promise<Response> {
    const creds = connectCredentials(request.headers, Date.now())
    if (!creds) return json(401, { code: 'unauthorized' })
    const { timestamp, signature, sigId } = creds

    const cached = readCachedCert(this.ctx.storage.kv.get(CERT_KEY))
    const decision = await decideConnect(
      cached,
      Date.now(),
      () => this.fetchCert(serverId),
      (pem) => verifyConnectSignature(pem, serverId, timestamp, signature),
    )
    if (decision.cache === null) this.ctx.storage.kv.delete(CERT_KEY)
    else if (decision.cache !== undefined) this.ctx.storage.kv.put(CERT_KEY, decision.cache)
    if (decision.action === 'reject') {
      return decision.status === 410 ? json(410, { code: 'removed' }) : json(401, { code: 'unauthorized' })
    }
    // A captured connect stays valid for the clock-skew window: each signature opens one socket.
    const replay = checkReplay(this.ctx.storage.kv.get<SeenConnect[]>(SEEN_KEY) ?? [], sigId, Date.now())
    this.ctx.storage.kv.put(SEEN_KEY, replay.seen)
    if (!replay.fresh) return json(401, { code: 'unauthorized' })

    // One socket per server: the newer connect proved the pinned key too, so it wins.
    for (const old of this.ctx.getWebSockets()) {
      try {
        old.close(CLOSE_REPLACED, 'replaced')
      } catch {
        // already closing
      }
    }
    this.session.reset('replaced')

    const pair = new WebSocketPair()
    this.ctx.acceptWebSocket(pair[1])
    return new Response(null, { status: 101, webSocket: pair[0] })
  }

  private async fetchCert(serverId: string): Promise<CertLookup> {
    const now = Date.now()
    if (!mayFetchCert(this.lastCertFetchAt, now)) return { kind: 'unavailable' }
    this.lastCertFetchAt = now
    const url = new URL('/api/agent/relay/cert', this.env.PLATFORM_ORIGIN)
    url.searchParams.set('server', serverId)
    const res = await fetch(url, { headers: { 'x-relay-secret': this.env.RELAY_SECRET } })
    const body: unknown = await res.json().catch(() => null)
    return interpretCertResponse(res.status, body)
  }

  private openSocket(): WebSocket | null {
    const open = this.ctx.getWebSockets().filter((ws) => ws.readyState === WebSocket.OPEN)
    return open.length ? open[open.length - 1] : null
  }

  private async relay(request: Request): Promise<Response> {
    const socket = this.openSocket()
    const none = onRequest(socket !== null)
    if (none || !socket) return json(none?.status ?? 503, none?.body ?? { code: 'no_agent' })

    const parsed = readRelayRequest(await request.text())
    if (!parsed.ok) return json(parsed.status, parsed.body)

    const started = this.session.begin(parsed.request)
    if (!started.ok) return json(started.answer.status, started.answer.body)
    try {
      socket.send(started.frame)
    } catch {
      this.session.pending.fail(parsed.request.id, 'closed')
    }
    try {
      return Response.json(await started.reply)
    } catch (e) {
      const answer = errorResponse(e instanceof RelayError ? e.code : 'closed')
      return json(answer.status, answer.body)
    }
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const answer = this.session.onMessage(message)
    if (answer) ws.send(answer)
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    try {
      ws.close(code, reason)
    } catch {
      // already closed
    }
    // A replaced socket closing must not fail the requests of the one that replaced it.
    const others = this.ctx.getWebSockets().filter((w) => w !== ws && w.readyState === WebSocket.OPEN)
    if (others.length === 0) this.session.reset('closed')
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws, 1011, 'error')
  }
}
