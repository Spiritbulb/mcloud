import { randomUUID, timingSafeEqual } from 'node:crypto'
import type http from 'node:http'
import { PLANS, TEMPLATES, ZONES, ZONE_ID } from './catalog.ts'
import { assertCapacity, instanceRequest, parseCreate } from './create.ts'
import { ApiError, errorBody } from './errors.ts'
import type { Lxd } from './lxd.ts'
import type { LxdInstance, Pending, UpcloudServer } from './lxd-types.ts'
import { instanceName, isManaged, pendingToServer, toServer } from './map.ts'

export type AppOptions = {
  lxd: Lxd
  token: string
  maxMemoryMiB: number
  log?: (msg: string) => void
}

type Action = 'start' | 'stop' | 'restart'

type Reply = { status: number; body?: unknown }

const MAX_BODY = 1024 * 1024
const DEFAULT_TIMEOUT = 60

const STORAGES = TEMPLATES.map(({ image: _image, ...rest }) => rest)

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

function obj(v: unknown): Record<string, unknown> | undefined {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined
}

function notFound(): ApiError {
  return new ApiError(404, 'SERVER_NOT_FOUND', 'Server not found')
}

function illegal(msg: string): ApiError {
  return new ApiError(409, 'SERVER_STATE_ILLEGAL', msg)
}

function readBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    let tooBig = false
    req.on('data', (c: Buffer) => {
      if (tooBig) return
      size += c.length
      if (size > MAX_BODY) {
        tooBig = true
        chunks.length = 0
        return
      }
      chunks.push(c)
    })
    req.on('error', reject)
    req.on('end', () => {
      if (tooBig) return reject(new ApiError(400, 'INVALID_REQUEST', 'Request body is larger than 1 MiB'))
      const text = Buffer.concat(chunks).toString('utf8')
      if (!text.trim()) return resolve(undefined)
      try {
        resolve(JSON.parse(text))
      } catch {
        reject(new ApiError(400, 'INVALID_REQUEST', 'Request body is not valid JSON'))
      }
    })
  })
}

export function createApp(opts: AppOptions): http.RequestListener {
  const { lxd, maxMemoryMiB } = opts
  const log = opts.log ?? ((msg: string) => console.error(msg))
  const expected = Buffer.from(opts.token)
  const pending = new Map<string, Pending>()
  const busy = new Set<string>()

  function authorized(req: http.IncomingMessage): boolean {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')
    if (!m) return false
    const given = Buffer.from(m[1])
    return given.length === expected.length && timingSafeEqual(given, expected)
  }

  // Runs work after the response is sent; never lets a rejection escape.
  function background(work: () => Promise<void>, onError: (err: unknown) => void, onDone: () => void): void {
    work()
      .then(onDone, err => {
        onDone()
        onError(err)
      })
      .catch(err => log(`reverb-upcloud: background handler failed: ${message(err)}`))
  }

  async function instances(): Promise<LxdInstance[]> {
    return (await lxd.listManaged()).filter(isManaged)
  }

  function uuidOf(i: LxdInstance): string {
    return i.config['user.upcloud.uuid']
  }

  async function servers(): Promise<UpcloudServer[]> {
    const list = await instances()
    const known = new Set(list.map(uuidOf))
    const out = list.map(i => toServer(i, busy.has(uuidOf(i))))
    for (const p of pending.values()) if (!known.has(p.uuid)) out.push(pendingToServer(p))
    return out
  }

  async function lookup(uuid: string): Promise<{ instance?: LxdInstance; pend?: Pending }> {
    const instance = (await instances()).find(i => uuidOf(i) === uuid)
    const pend = pending.get(uuid)
    if (!instance && !pend) throw notFound()
    return { instance, pend }
  }

  async function getServer(uuid: string): Promise<Reply> {
    const { instance, pend } = await lookup(uuid)
    const server = instance ? toServer(instance, busy.has(uuid)) : pendingToServer(pend!)
    return { status: 200, body: { server } }
  }

  async function createServer(body: unknown): Promise<Reply> {
    const spec = parseCreate(body)
    const managed = await instances()
    // No await between the capacity check and the insert, so racing creates see each other.
    assertCapacity(managed, [...pending.values()], spec.plan, maxMemoryMiB)
    const taken = new Set([...managed.map(i => i.name), ...[...pending.keys()].map(instanceName)])
    let uuid = randomUUID()
    while (taken.has(instanceName(uuid))) uuid = randomUUID()
    const pend: Pending = { uuid, title: spec.title, hostname: spec.hostname, zone: ZONE_ID, plan: spec.plan.name, labels: spec.labels }
    pending.set(uuid, pend)
    busy.add(uuid)

    const name = instanceName(uuid)
    let ok = false
    background(
      async () => {
        await lxd.create(instanceRequest(uuid, spec))
        await lxd.setState(name, 'start', false, DEFAULT_TIMEOUT)
        ok = true
      },
      err => {
        pend.failed = message(err)
        log(`reverb-upcloud: create ${name} (${uuid}) failed: ${pend.failed}`)
      },
      () => {
        if (ok) pending.delete(uuid)
        busy.delete(uuid)
      },
    )
    return { status: 202, body: { server: pendingToServer(pend) } }
  }

  async function runAction(uuid: string, action: Action, body: unknown): Promise<Reply> {
    const { instance } = await lookup(uuid)
    if (!instance || busy.has(uuid)) throw illegal(`Server is busy and cannot ${action} now`)
    const params = obj(obj(body)?.[`${action}_server`])
    const force = params?.stop_type === 'hard'
    const t = params?.timeout
    const timeout = typeof t === 'number' && Number.isFinite(t) && t > 0 ? t : DEFAULT_TIMEOUT

    busy.add(uuid)
    const server = toServer(instance, true)
    background(
      () => lxd.setState(instance.name, action, force, timeout),
      err => log(`reverb-upcloud: ${action} ${instance.name} (${uuid}) failed: ${message(err)}`),
      () => busy.delete(uuid),
    )
    return { status: 200, body: { server } }
  }

  async function renameServer(uuid: string, body: unknown): Promise<Reply> {
    const title = obj(obj(body)?.server)?.title
    if (typeof title !== 'string' || !title.trim()) throw new ApiError(400, 'INVALID_REQUEST', 'server.title is required')
    const { instance } = await lookup(uuid)
    if (!instance) throw illegal('Server is still being created')
    await lxd.setConfig(instance.name, { 'user.upcloud.title': title.trim() })
    return getServer(uuid)
  }

  async function deleteServer(uuid: string): Promise<Reply> {
    const { instance, pend } = await lookup(uuid)
    if (pend?.failed) {
      if (instance?.status === 'Running') throw illegal('Server is running; stop it before deleting')
      if (instance) await lxd.remove(instance.name)
      pending.delete(uuid)
      return { status: 204 }
    }
    if (!instance) throw illegal('Server is still being created')
    if (toServer(instance, busy.has(uuid)).state !== 'stopped') throw illegal('Server must be stopped before deleting')
    busy.add(uuid)
    try {
      await lxd.remove(instance.name)
    } finally {
      busy.delete(uuid)
    }
    return { status: 204 }
  }

  async function route(req: http.IncomingMessage): Promise<Reply> {
    if (!authorized(req)) throw new ApiError(401, 'AUTHENTICATION_FAILED', 'Authentication failed using the given token')
    const method = req.method ?? 'GET'
    const path = new URL(req.url ?? '/', 'http://localhost').pathname.replace(/\/+$/, '')
    const parts = path.split('/').slice(1)
    if (parts[0] !== '1.3') throw unknownRoute()
    const [, resource, id, action] = parts
    const n = parts.length

    if (method === 'GET' && n === 2 && resource === 'zone') return { status: 200, body: { zones: { zone: ZONES } } }
    if (method === 'GET' && n === 2 && resource === 'plan') return { status: 200, body: { plans: { plan: PLANS } } }
    if (method === 'GET' && n === 3 && resource === 'storage' && id === 'template') {
      return { status: 200, body: { storages: { storage: STORAGES } } }
    }
    if (resource !== 'server') throw unknownRoute()
    let uuid: string | undefined
    try {
      uuid = id === undefined ? undefined : decodeURIComponent(id)
    } catch {
      throw notFound()
    }

    if (n === 2 && method === 'GET') return { status: 200, body: { servers: { server: await servers() } } }
    if (n === 2 && method === 'POST') return createServer(await readBody(req))
    if (n === 3 && uuid) {
      if (method === 'GET') return getServer(uuid)
      if (method === 'PUT') return renameServer(uuid, await readBody(req))
      if (method === 'DELETE') return deleteServer(uuid)
    }
    if (n === 4 && uuid && method === 'POST' && (action === 'start' || action === 'stop' || action === 'restart')) {
      return runAction(uuid, action, await readBody(req))
    }
    throw unknownRoute()
  }

  function unknownRoute(): ApiError {
    return new ApiError(404, 'RESOURCE_NOT_FOUND', 'Resource not found')
  }

  function send(res: http.ServerResponse, reply: Reply): void {
    if (res.headersSent) return
    if (reply.body === undefined) {
      res.writeHead(reply.status)
      res.end()
      return
    }
    const payload = JSON.stringify(reply.body)
    res.writeHead(reply.status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) })
    res.end(payload)
  }

  function failure(err: unknown): Reply {
    if (err instanceof ApiError) return { status: err.status, body: errorBody(err.code, err.message) }
    return { status: 500, body: errorBody('INTERNAL_ERROR', message(err)) }
  }

  return (req, res) => {
    route(req)
      .catch(failure)
      .then(reply => send(res, reply))
      .catch(err => {
        log(`reverb-upcloud: failed to send response: ${message(err)}`)
        if (!res.writableEnded) res.destroy()
      })
  }
}
