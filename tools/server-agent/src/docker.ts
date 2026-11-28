// Docker Engine API over the local Unix socket. Everything the agent does to containers goes through here.
// Engine error messages can contain paths, so they are never forwarded; each status gets our own wording.
import http from 'node:http'
import fs from 'node:fs'
import type { AgentContainer, AgentPort, ContainerState, RunContainerInput } from '@mcloud/agent-protocol/types'
import { HttpError } from './errors'
import type { DockerClient } from './types'

// The version this agent was written against. Newer Engines refuse anything below their minimum
// (Engine 29 refuses below 1.44), so the client negotiates; see negotiateApiVersion.
const PREFERRED_API = '1.41'
const DEFAULT_MIN_API = '1.24'
const MANAGED_LABEL = 'mcloud.managed'
const APP_LABEL = 'mcloud.app'
const DEFAULT_TIMEOUT_MS = 15_000
const PULL_TIMEOUT_MS = 170_000

export type DockerContainerSummary = {
  Id: string
  Names: string[]
  Image: string
  State: string
  Status: string
  Ports?: { IP?: string; PrivatePort: number; PublicPort?: number; Type: string }[]
  Labels?: Record<string, string> | null
}

const unavailable = () => new HttpError(503, 'docker_unavailable', 'Docker is not running on this server.')
const unsupported = () =>
  new HttpError(503, 'docker_unavailable', "The version of Docker on this server isn't supported by the panel.")

function parseApi(v: unknown): [number, number] | null {
  if (typeof v !== 'string') return null
  const m = /^(\d+)\.(\d+)$/.exec(v.trim())
  return m ? [Number(m[1]), Number(m[2])] : null
}

/** Compares two "major.minor" API versions numerically (so 1.9 < 1.41). */
export function compareApi(a: string, b: string): number {
  const x = parseApi(a) ?? [0, 0]
  const y = parseApi(b) ?? [0, 0]
  return x[0] - y[0] || x[1] - y[1]
}

/**
 * The API version to speak: our preferred 1.41, raised to the Engine's minimum, capped at the
 * Engine's maximum. Null when no version satisfies both ends.
 */
export function negotiateApiVersion(info: { ApiVersion?: unknown; MinAPIVersion?: unknown }): string | null {
  const min = parseApi(info.MinAPIVersion) ? String(info.MinAPIVersion).trim() : DEFAULT_MIN_API
  const max = parseApi(info.ApiVersion) ? String(info.ApiVersion).trim() : null
  let chosen = compareApi(min, PREFERRED_API) > 0 ? min : PREFERRED_API
  if (max && compareApi(chosen, max) > 0) chosen = max
  if (compareApi(chosen, min) < 0) return null
  return chosen
}

type Reply = { status: number; body: Buffer }

/** The socket failed (missing, refused, reset or timed out). Callers turn it into `unavailable()`. */
class SocketError extends Error {}

function request(
  socketPath: string,
  method: string,
  path: string,
  body?: unknown,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body))
    const req = http.request(
      {
        socketPath,
        method,
        path,
        headers: payload ? { 'content-type': 'application/json', 'content-length': payload.length } : {},
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (c: Buffer) => chunks.push(c))
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks) }))
        res.on('error', () => reject(new SocketError()))
      },
    )
    req.setTimeout(timeoutMs, () => req.destroy())
    req.on('error', () => reject(new SocketError()))
    req.end(payload)
  })
}

function failure(status: number): HttpError {
  if (status === 404) return new HttpError(404, 'not_found', 'That container was not found.')
  if (status === 409) return new HttpError(409, 'conflict', 'That name is already in use, or the container is in a state that does not allow this.')
  return new HttpError(502, 'internal', 'Docker could not complete that request.')
}

function parseJson<T>(reply: Reply): T {
  try {
    return JSON.parse(reply.body.toString('utf8')) as T
  } catch {
    throw failure(500)
  }
}

const STATES: Record<string, ContainerState> = {
  running: 'running',
  restarting: 'restarting',
  paused: 'paused',
  created: 'created',
  exited: 'exited',
}

export function toAgentContainer(
  summary: DockerContainerSummary,
  stats?: { cpuPercent: number; memoryBytes: number },
): AgentContainer {
  const seen = new Set<string>()
  const ports: AgentPort[] = []
  for (const p of summary.Ports ?? []) {
    if (!p.PublicPort) continue
    const protocol = p.Type === 'udp' ? 'udp' : 'tcp'
    const key = `${p.PublicPort}/${p.PrivatePort}/${protocol}`
    if (seen.has(key)) continue
    seen.add(key)
    ports.push({ host: p.PublicPort, container: p.PrivatePort, protocol })
  }
  const app = summary.Labels?.[APP_LABEL]
  return {
    id: summary.Id.slice(0, 12),
    name: (summary.Names[0] ?? summary.Id).replace(/^\//, ''),
    image: summary.Image,
    state: STATES[summary.State] ?? 'exited',
    status: summary.Status,
    ports,
    cpuPercent: stats?.cpuPercent ?? 0,
    memoryBytes: stats?.memoryBytes ?? 0,
    // The list endpoint does not carry restart counts; reading them would cost a call per container.
    restartCount: 0,
    ...(app ? { app } : {}),
  }
}

export function createBody(input: RunContainerInput, _name: string): object {
  const exposed: Record<string, object> = {}
  const bindings: Record<string, { HostPort: string }[]> = {}
  for (const p of input.ports) {
    const key = `${p.container}/tcp`
    exposed[key] = {}
    bindings[key] = [...(bindings[key] ?? []), { HostPort: String(p.host) }]
  }
  return {
    Image: input.image,
    Env: Object.entries(input.env).map(([k, v]) => `${k}=${v}`),
    Labels: { [MANAGED_LABEL]: '1' },
    ExposedPorts: exposed,
    HostConfig: {
      PortBindings: bindings,
      RestartPolicy: { Name: 'unless-stopped' },
    },
  }
}

function splitLines(text: string): string[] {
  const lines = text.split('\n')
  if (lines[lines.length - 1] === '') lines.pop()
  return lines.map((l) => l.replace(/\r$/, ''))
}

/** Docker multiplexes stdout and stderr in frames with an 8-byte header; a TTY container sends plain text. */
export function demuxLogs(buf: Buffer): string[] {
  if (buf.length === 0) return []
  const framed = buf.length >= 8 && buf[0] <= 2 && buf[1] === 0 && buf[2] === 0 && buf[3] === 0
  if (!framed) return splitLines(buf.toString('utf8'))
  const lines: string[] = []
  let offset = 0
  while (offset + 8 <= buf.length) {
    const size = buf.readUInt32BE(offset + 4)
    const end = Math.min(offset + 8 + size, buf.length)
    lines.push(...splitLines(buf.subarray(offset + 8, end).toString('utf8')))
    offset = end
  }
  return lines
}

/** Splits "reg.io:5000/org/app:1.2@sha256:..." into the repository and the tag (or digest) the Engine expects. */
export function parseImageRef(ref: string): { repo: string; tag: string } {
  const at = ref.indexOf('@')
  const digest = at >= 0 ? ref.slice(at + 1) : null
  const rest = at >= 0 ? ref.slice(0, at) : ref
  const colon = rest.lastIndexOf(':')
  const hasTag = colon > rest.lastIndexOf('/')
  const repo = hasTag ? rest.slice(0, colon) : rest
  const tag = hasTag ? rest.slice(colon + 1) : 'latest'
  return { repo, tag: digest ?? tag }
}

type Stats = {
  cpu_stats?: { cpu_usage?: { total_usage?: number }; system_cpu_usage?: number; online_cpus?: number }
  precpu_stats?: { cpu_usage?: { total_usage?: number }; system_cpu_usage?: number }
  memory_stats?: { usage?: number; stats?: Record<string, number> }
}

function summariseStats(s: Stats): { cpuPercent: number; memoryBytes: number } {
  // one-shot stats carry no previous sample (precpu_stats is empty or zeroed), so there is no honest delta.
  const hasPrevious = Boolean(s.precpu_stats?.system_cpu_usage) && Boolean(s.precpu_stats?.cpu_usage?.total_usage)
  const cpuDelta = (s.cpu_stats?.cpu_usage?.total_usage ?? 0) - (s.precpu_stats?.cpu_usage?.total_usage ?? 0)
  const sysDelta = (s.cpu_stats?.system_cpu_usage ?? 0) - (s.precpu_stats?.system_cpu_usage ?? 0)
  const cpus = s.cpu_stats?.online_cpus ?? 1
  const cpuPercent = hasPrevious && cpuDelta > 0 && sysDelta > 0 ? Math.round((cpuDelta / sysDelta) * cpus * 1000) / 10 : 0
  const cache = s.memory_stats?.stats?.inactive_file ?? s.memory_stats?.stats?.total_inactive_file ?? 0
  const memoryBytes = Math.max(0, (s.memory_stats?.usage ?? 0) - cache)
  return { cpuPercent, memoryBytes }
}

type VersionInfo = { Version?: unknown; ApiVersion?: unknown; MinAPIVersion?: unknown }

export function createDockerClient(socketPath = '/var/run/docker.sock'): DockerClient {
  // The negotiated "/v1.xx" prefix, cached per client. Cleared on a socket error so a Docker that is
  // installed or upgraded later is negotiated again.
  let prefix: string | null = null

  /** Unversioned GET /version: the Engine answers it whatever version it speaks. */
  async function readVersion(timeoutMs?: number): Promise<{ status: number; info: VersionInfo | null }> {
    const reply = await request(socketPath, 'GET', '/version', undefined, timeoutMs)
    if (reply.status !== 200) return { status: reply.status, info: null }
    try {
      return { status: 200, info: JSON.parse(reply.body.toString('utf8')) as VersionInfo }
    } catch {
      return { status: 200, info: null }
    }
  }

  function remember(info: VersionInfo | null): string | null {
    const v = info ? negotiateApiVersion(info) : null
    prefix = v ? `/v${v}` : null
    return prefix
  }

  async function apiPrefix(): Promise<string> {
    if (prefix) return prefix
    const { status, info } = await readVersion()
    if (status !== 200) throw unavailable()
    const p = remember(info)
    if (!p) throw unsupported()
    return p
  }

  const call = async (method: string, path: string, body?: unknown, timeoutMs?: number): Promise<Reply> => {
    try {
      const reply = await request(socketPath, method, (await apiPrefix()) + path, body, timeoutMs)
      // The Engine refused the negotiated version anyway (it changed under us): start over next time.
      if (reply.status === 400 && /client version .* is too (old|new)/i.test(reply.body.toString('utf8'))) {
        prefix = null
        throw unsupported()
      }
      return reply
    } catch (e) {
      if (e instanceof SocketError) {
        prefix = null
        throw unavailable()
      }
      throw e
    }
  }
  const enc = encodeURIComponent

  async function pull(image: string): Promise<void> {
    const { repo, tag } = parseImageRef(image)
    const reply = await call('POST', `/images/create?fromImage=${enc(repo)}&tag=${enc(tag)}`, undefined, PULL_TIMEOUT_MS)
    const failed = new HttpError(502, 'internal', "Couldn't download that image.")
    if (reply.status !== 200) throw failed
    for (const line of splitLines(reply.body.toString('utf8'))) {
      if (!line.trim()) continue
      try {
        const msg = JSON.parse(line) as { error?: unknown; errorDetail?: unknown }
        if (msg.error || msg.errorDetail) throw failed
      } catch (e) {
        if (e === failed) throw e
      }
    }
  }

  async function summaryById(id: string): Promise<DockerContainerSummary> {
    const filters = enc(JSON.stringify({ id: [id] }))
    const reply = await call('GET', `/containers/json?all=1&filters=${filters}`)
    if (reply.status !== 200) throw failure(reply.status)
    const found = parseJson<DockerContainerSummary[]>(reply)[0]
    if (!found) throw failure(404)
    return found
  }

  return {
    async version() {
      try {
        fs.statSync(socketPath)
      } catch {
        return null
      }
      try {
        const { status, info } = await readVersion(3000)
        if (status !== 200) return { running: false }
        remember(info)
        const v = info?.Version
        return { running: true, ...(typeof v === 'string' && v ? { version: v } : {}) }
      } catch {
        prefix = null
        return { running: false }
      }
    },

    async list() {
      const reply = await call('GET', '/containers/json?all=1')
      if (reply.status !== 200) throw failure(reply.status)
      const summaries = parseJson<DockerContainerSummary[]>(reply)
      return Promise.all(
        summaries.map(async (s) => {
          if (s.State !== 'running') return toAgentContainer(s)
          try {
            const st = await call('GET', `/containers/${enc(s.Id)}/stats?stream=false&one-shot=true`)
            return toAgentContainer(s, st.status === 200 ? summariseStats(parseJson<Stats>(st)) : undefined)
          } catch {
            return toAgentContainer(s)
          }
        }),
      )
    },

    async run(input) {
      const name = input.name
      if (!name) throw new HttpError(400, 'invalid', 'A container name is required.')
      await pull(input.image)
      const created = await call('POST', `/containers/create?name=${enc(name)}`, createBody(input, name))
      if (created.status !== 201) throw failure(created.status)
      const id = parseJson<{ Id: string }>(created).Id
      const started = await call('POST', `/containers/${enc(id)}/start`)
      if (started.status !== 204 && started.status !== 304) {
        await call('DELETE', `/containers/${enc(id)}?force=true`).catch(() => undefined)
        const taken = /port is already allocated|address already in use/i.test(started.body.toString('utf8'))
        if (taken) throw new HttpError(409, 'conflict', 'One of the ports is already in use on this server.')
        throw failure(started.status)
      }
      return toAgentContainer(await summaryById(id))
    },

    async action(name, action) {
      const reply = await call('POST', `/containers/${enc(name)}/${action}`, undefined, 60_000)
      if (reply.status !== 204 && reply.status !== 304) throw failure(reply.status)
    },

    async remove(name) {
      const reply = await call('DELETE', `/containers/${enc(name)}?force=true`, undefined, 60_000)
      if (reply.status !== 204) throw failure(reply.status)
    },

    async logs(name, tail) {
      const reply = await call('GET', `/containers/${enc(name)}/logs?stdout=1&stderr=1&tail=${tail}`)
      if (reply.status !== 200) throw failure(reply.status)
      return demuxLogs(reply.body)
    },
  }
}
