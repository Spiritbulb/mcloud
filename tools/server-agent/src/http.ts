// The agent's HTTP request pipeline: body cap, authentication, routing.
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AgentHealth } from '@mcloud/agent-protocol/types'
import { containerRoutes } from './containers'
import { HttpError, sendError, sendJson } from './errors'
import type { AgentDeps } from './types'

const MAX_BODY_BYTES = 1024 * 1024

const unauthorized = () => new HttpError(401, 'unauthorized', 'Unauthorized.')
const tooLarge = () => new HttpError(400, 'invalid', 'The request body is too large.')

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buf = chunk as Buffer
    size += buf.length
    if (size > MAX_BODY_BYTES) throw tooLarge()
    chunks.push(buf)
  }
  return Buffer.concat(chunks).toString('utf8')
}

function dockerHealth(v: Awaited<ReturnType<AgentDeps['docker']['version']>>): AgentHealth['docker'] {
  if (!v) return { installed: false, running: false }
  if (!v.running) return { installed: true, running: false }
  return { installed: true, running: true, version: v.version }
}

async function health(deps: AgentDeps): Promise<AgentHealth> {
  const docker = await deps.docker.version()
  return {
    version: deps.version,
    uptimeSeconds: Math.floor((Date.now() - deps.startedAt) / 1000),
    docker: dockerHealth(docker),
    features: deps.features,
  }
}

async function route(
  deps: AgentDeps,
  method: string,
  url: string,
  body: string,
  res: ServerResponse,
): Promise<void> {
  const [path, query = ''] = url.split('?')
  if (method === 'GET' && path === '/v1/health') return sendJson(res, 200, await health(deps))
  if (method === 'GET' && path === '/v1/stats') return sendJson(res, 200, await deps.stats.snapshot())
  if (method === 'GET' && path === '/v1/apps') return sendJson(res, 200, { apps: [] })
  const handled = await containerRoutes(deps.docker)(method, path, new URLSearchParams(query), body)
  if (handled) {
    if (handled.status === 204) {
      res.writeHead(204)
      res.end()
      return
    }
    return sendJson(res, handled.status, handled.body)
  }
  throw new HttpError(404, 'not_found', 'Not found.')
}

export function createAgentHandler(deps: AgentDeps): (req: IncomingMessage, res: ServerResponse) => void {
  return (req, res) => {
    void (async () => {
      const method = req.method ?? 'GET'
      const url = req.url ?? '/'
      // Refuse what can be refused from the headers before reading a byte of the body.
      if (!deps.auth) throw unauthorized()
      const declared = Number(req.headers['content-length'])
      if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) throw tooLarge()
      if (!deps.auth.precheck(req.headers)) throw unauthorized()
      const body = await readBody(req)
      if (!deps.auth({ method, path: url, headers: req.headers, body })) throw unauthorized()
      await route(deps, method, url, body, res)
    })().catch((err) => sendError(res, err))
  }
}
