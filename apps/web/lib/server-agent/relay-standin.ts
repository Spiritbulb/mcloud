// apps/web/lib/server-agent/relay-standin.ts
// Test helper: an in-process stand-in for the relay Worker (tools/agent-relay) on a loopback port.
// It speaks the same two endpoints and the same chunk rule, so the platform transport can be driven
// against a fake agent socket (agent-transport.test.ts) or the real Go agent (agent-contract.test.ts).
//
//   const relay = await startRelayStandin({ secret, certPemFor: (serverId) => pem | null, maxReplyBytes? })
//   relay.url          'http://127.0.0.1:<port>'  (use as AgentTarget.relayUrl; the secret is AgentTarget.relaySecret)
//   relay.wsUrl        'ws://127.0.0.1:<port>/v1/connect'  (what an agent dials)
//   relay.connected(serverId): boolean   whether an agent socket is currently attached
//   relay.waitForAgent(serverId, ms?): Promise<void>   resolves once the agent has connected
//   relay.close(): Promise<void>
//
// POST /v1/servers/<id>/request (x-relay-secret, RelayRequest JSON): 200 + RelayReply, or {code}
//   401 unauthorized, 400 invalid, 409 duplicate_id, 503 no_agent, 504 timeout, 502 reply_too_large / bad_reply.
// GET /v1/connect (WebSocket upgrade) with x-mcloud-server, x-mcloud-agent-timestamp and
//   x-mcloud-agent-signature, checked with verifyConnect against certPemFor(serverId); else 401.
//   A newer connect replaces the older socket (closed with 4000). Frames: see the relay README;
//   a reply sent as chunks is reassembled by seq; ping is answered with pong.
// maxReplyBytes (default 5 MiB) caps the decoded reply body like the Worker does; raise it to let an
// oversized reply through to the platform's own cap.
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { WebSocketServer, type WebSocket } from 'ws'
import { parseRelayReply, parseRelayRequest, verifyConnect, type RelayReply } from '@mcloud/agent-protocol/relay'

export type RelayStandinOptions = {
  secret: string
  certPemFor: (serverId: string) => string | null
  maxReplyBytes?: number
}

export type RelayStandin = {
  url: string
  wsUrl: string
  connected(serverId: string): boolean
  waitForAgent(serverId: string, timeoutMs?: number): Promise<void>
  close(): Promise<void>
}

type Pending = { done: (r: { reply: RelayReply } | { status: number; code: string }) => void; chunks: Buffer[]; nextSeq: number; bytes: number }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_CHUNK_BYTES = 512 * 1024

export async function startRelayStandin(opts: RelayStandinOptions): Promise<RelayStandin> {
  const maxReply = opts.maxReplyBytes ?? 5 * 1024 * 1024
  const agents = new Map<string, WebSocket>()
  const pending = new Map<string, Map<string, Pending>>() // serverId -> request id -> pending
  const waiters = new Map<string, Array<() => void>>()
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 })

  const json = (res: http.ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(body))
  }

  function failAll(serverId: string) {
    const m = pending.get(serverId)
    pending.delete(serverId)
    for (const p of m?.values() ?? []) p.done({ status: 503, code: 'no_agent' })
  }

  function onMessage(serverId: string, ws: WebSocket, raw: Buffer) {
    let frame: { type?: string; id?: string; seq?: number; last?: boolean; data?: string; reply?: unknown }
    try {
      frame = JSON.parse(raw.toString('utf8'))
    } catch {
      return
    }
    if (frame.type === 'ping') return void ws.send(JSON.stringify({ type: 'pong' }))
    const reqs = pending.get(serverId)
    if (frame.type === 'reply') {
      const reply = parseRelayReply(frame.reply)
      const p = reply && reqs?.get(reply.id)
      if (!reply || !p) return
      if (Buffer.byteLength(reply.body, 'base64') > maxReply) return p.done({ status: 502, code: 'reply_too_large' })
      return p.done({ reply })
    }
    if (frame.type === 'chunk' && typeof frame.id === 'string') {
      const p = reqs?.get(frame.id)
      if (!p) return
      if (frame.seq !== p.nextSeq || typeof frame.data !== 'string' || typeof frame.last !== 'boolean') return p.done({ status: 502, code: 'bad_reply' })
      const part = Buffer.from(frame.data, 'base64')
      if (part.length > MAX_CHUNK_BYTES) return p.done({ status: 502, code: 'bad_reply' })
      p.nextSeq++
      p.bytes += part.length
      if (p.bytes > maxReply * 2) return p.done({ status: 502, code: 'reply_too_large' })
      p.chunks.push(part)
      if (!frame.last) return
      let reply: RelayReply | null = null
      try {
        reply = parseRelayReply(JSON.parse(Buffer.concat(p.chunks).toString('utf8')))
      } catch {
        // falls through to bad_reply
      }
      if (!reply || reply.id !== frame.id) return p.done({ status: 502, code: 'bad_reply' })
      if (Buffer.byteLength(reply.body, 'base64') > maxReply) return p.done({ status: 502, code: 'reply_too_large' })
      p.done({ reply })
    }
  }

  const server = http.createServer((req, res) => {
    const m = /^\/v1\/servers\/([^/]+)\/request$/.exec(req.url ?? '')
    if (req.method !== 'POST' || !m) return json(res, 404, { code: 'not_found' })
    if (req.headers['x-relay-secret'] !== opts.secret) return json(res, 401, { code: 'unauthorized' })
    const serverId = decodeURIComponent(m[1])
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      if (!UUID_RE.test(serverId)) return json(res, 400, { code: 'invalid' })
      let envelope
      try {
        envelope = parseRelayRequest(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        envelope = null
      }
      if (!envelope) return json(res, 400, { code: 'invalid' })
      const ws = agents.get(serverId)
      if (!ws) return json(res, 503, { code: 'no_agent' })
      let reqs = pending.get(serverId)
      if (!reqs) pending.set(serverId, (reqs = new Map()))
      if (reqs.has(envelope.id)) return json(res, 409, { code: 'duplicate_id' })
      const id = envelope.id
      const timer = setTimeout(() => p.done({ status: 504, code: 'timeout' }), Math.min(envelope.timeoutMs, 180_000))
      const p: Pending = {
        chunks: [], nextSeq: 0, bytes: 0,
        done: (r) => {
          clearTimeout(timer)
          pending.get(serverId)?.delete(id)
          if ('reply' in r) json(res, 200, r.reply)
          else json(res, r.status, { code: r.code })
        },
      }
      reqs.set(id, p)
      res.on('close', () => { clearTimeout(timer); pending.get(serverId)?.delete(id) })
      ws.send(JSON.stringify({ type: 'request', request: envelope }))
    })
  })

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://relay')
    const serverId = String(req.headers['x-mcloud-server'] ?? '')
    const pem = UUID_RE.test(serverId) ? opts.certPemFor(serverId) : null
    const ok = url.pathname === '/v1/connect' && pem
      && verifyConnect(pem, {
        server: serverId,
        timestamp: String(req.headers['x-mcloud-agent-timestamp'] ?? ''),
        signature: String(req.headers['x-mcloud-agent-signature'] ?? ''),
      }).ok
    if (!ok) {
      socket.write('HTTP/1.1 401 Unauthorized\r\ncontent-type: application/json\r\nconnection: close\r\n\r\n{"code":"unauthorized"}')
      return void socket.destroy()
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const old = agents.get(serverId)
      agents.set(serverId, ws)
      if (old) {
        failAll(serverId)
        old.close(4000, 'replaced')
      }
      ws.on('message', (data: Buffer) => onMessage(serverId, ws, data))
      ws.on('close', () => {
        if (agents.get(serverId) !== ws) return
        agents.delete(serverId)
        failAll(serverId)
      })
      for (const w of waiters.get(serverId) ?? []) w()
      waiters.delete(serverId)
    })
  })

  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as AddressInfo).port

  return {
    url: `http://127.0.0.1:${port}`,
    wsUrl: `ws://127.0.0.1:${port}/v1/connect`,
    connected: (serverId) => agents.has(serverId),
    waitForAgent: (serverId, timeoutMs = 5000) =>
      agents.has(serverId)
        ? Promise.resolve()
        : new Promise<void>((resolve, reject) => {
            const t = setTimeout(() => reject(new Error('agent did not connect')), timeoutMs)
            const list = waiters.get(serverId) ?? []
            list.push(() => { clearTimeout(t); resolve() })
            waiters.set(serverId, list)
          }),
    close: () =>
      new Promise<void>((resolve) => {
        for (const ws of agents.values()) ws.terminate()
        wss.close()
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}
