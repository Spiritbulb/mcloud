// Container endpoints. Pure with respect to HTTP: takes the request pieces, returns a status and body.
import type { AgentContainer, RunContainerInput } from '@mcloud/agent-protocol/types'
import { validateContainerName, validateRunInput } from '@mcloud/agent-protocol/validation'
import { HttpError } from './errors'
import type { DockerClient } from './types'

export type RouteResult = { status: number; body?: unknown }
export type ContainerRoutes = (method: string, path: string, search: URLSearchParams, body: string) => Promise<RouteResult | null>

const invalid = (message: string) => new HttpError(400, 'invalid', message)

/** "ghcr.io/org/app:1" becomes "app"; the result always passes validateContainerName. */
export function slugFromImage(image: string): string {
  const noDigest = image.split('@')[0]
  const last = noDigest.split('/').pop() ?? ''
  const noTag = last.split(':')[0]
  const slug = noTag.toLowerCase().replace(/[^a-z0-9_.-]/g, '-').replace(/^[^a-z0-9]+/, '').slice(0, 63)
  return slug || 'app'
}

function parseRunBody(raw: string): RunContainerInput {
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    throw invalid('The request was not valid JSON.')
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw invalid('The request must be a JSON object.')
  const d = data as Record<string, unknown>
  if (typeof d.image !== 'string') throw invalid('Enter an image name, such as nginx:alpine.')
  if (d.name !== undefined && typeof d.name !== 'string') throw invalid('The container name must be text.')
  const ports = d.ports ?? []
  if (!Array.isArray(ports)) throw invalid('Ports must be a list.')
  for (const p of ports) {
    if (!p || typeof p !== 'object' || typeof (p as { host?: unknown }).host !== 'number' || typeof (p as { container?: unknown }).container !== 'number') {
      throw invalid('Each port needs a host and a container number.')
    }
  }
  const env = d.env ?? {}
  if (!env || typeof env !== 'object' || Array.isArray(env)) throw invalid('Environment variables must be an object.')
  const entries = Object.entries(env as Record<string, unknown>)
  if (entries.length > 100) throw invalid('Set at most 100 environment variables.')
  for (const [k, v] of entries) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) throw invalid(`"${k.slice(0, 40)}" is not a valid environment variable name.`)
    if (typeof v !== 'string') throw invalid('Environment variable values must be text.')
  }
  return {
    image: d.image.trim(),
    ...(d.name !== undefined ? { name: d.name } : {}),
    ports: ports as RunContainerInput['ports'],
    env: env as Record<string, string>,
  }
}

async function runContainer(docker: DockerClient, raw: string): Promise<RouteResult> {
  const input = parseRunBody(raw)
  const problem = validateRunInput(input)
  if (problem) throw invalid(problem)
  const name = input.name ?? slugFromImage(input.image)
  const nameProblem = validateContainerName(name)
  if (nameProblem) throw invalid(nameProblem)

  const existing = await docker.list()
  if (existing.some((c) => c.name === name)) throw new HttpError(409, 'conflict', `The name "${name}" is already in use.`)
  for (const p of input.ports) {
    const owner = existing.find((c) => c.ports.some((q) => q.host === p.host))
    if (owner) throw new HttpError(409, 'conflict', `Port ${p.host} is already used by "${owner.name}".`)
  }
  const container: AgentContainer = await docker.run({ ...input, name })
  return { status: 200, body: { container } }
}

function parseTail(search: URLSearchParams): number {
  const raw = search.get('tail')
  if (raw === null) return 200
  if (!/^\d+$/.test(raw)) throw invalid('tail must be a whole number from 1 to 1000.')
  const n = Number(raw)
  if (n < 1 || n > 1000) throw invalid('tail must be a whole number from 1 to 1000.')
  return n
}

function checkName(encoded: string): string {
  let name: string
  try {
    name = decodeURIComponent(encoded)
  } catch {
    throw invalid('That is not a valid container name.')
  }
  if (validateContainerName(name)) throw invalid('That is not a valid container name.')
  return name
}

export function containerRoutes(docker: DockerClient): ContainerRoutes {
  return async (method, path, search, body) => {
    if (path === '/v1/containers') {
      if (method === 'GET') return { status: 200, body: { containers: await docker.list() } }
      if (method === 'POST') return runContainer(docker, body)
      return null
    }
    const m = /^\/v1\/containers\/([^/]+)(?:\/(start|stop|restart|logs))?$/.exec(path)
    if (!m) return null
    const name = checkName(m[1])
    const sub = m[2]
    if (!sub && method === 'DELETE') {
      await docker.remove(name)
      return { status: 204 }
    }
    if ((sub === 'start' || sub === 'stop' || sub === 'restart') && method === 'POST') {
      await docker.action(name, sub)
      return { status: 204 }
    }
    if (sub === 'logs' && method === 'GET') {
      return { status: 200, body: { lines: await docker.logs(name, parseTail(search)) } }
    }
    return null
  }
}
