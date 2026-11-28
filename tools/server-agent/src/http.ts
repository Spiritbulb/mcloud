// The agent's HTTP request pipeline: body cap, authentication, routing.
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AgentHealth } from '@mcloud/agent-protocol/types'
import { HttpError, sendError, sendJson } from './errors'
import type { AgentDeps } from './types'

const MAX_BODY_BYTES = 1024 * 1024

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buf = chunk as Buffer
    size += buf.length
    if (size > MAX_BODY_BYTES) throw new HttpError(400, 'invalid', 'The request body is too large.')
    chunks.push(buf)
  }
  return Buffer.concat(chunks).toString('utf8')
}

async function health(deps: AgentDeps): Promise<AgentHealth> {
  const docker = await deps.docker.version()
  return {
    version: deps.version,
    uptimeSeconds: Math.floor((Date.now() - deps.startedAt) / 1000),
    docker: docker ? { installed: true, running: docker.running, version: docker.version } : { installed: false, running: false },
    features: deps.features,
  }
}

async function route(deps: AgentDeps, method: string, path: string, res: ServerResponse): Promise<void> {
  if (method === 'GET' && path === '/v1/health') return sendJson(res, 200, await health(deps))
  if (method === 'GET' && path === '/v1/stats') return sendJson(res, 200, await deps.stats.snapshot())
  if (method === 'GET' && path === '/v1/apps') return sendJson(res, 200, { apps: [] })
  throw new HttpError(404, 'not_found', 'Not found.')
}

export function createAgentHandler(deps: AgentDeps): (req: IncomingMessage, res: ServerResponse) => void {
  return (req, res) => {
    void (async () => {
      const body = await readBody(req)
      const method = req.method ?? 'GET'
      const url = req.url ?? '/'
      const ok = deps.auth?.({ method, path: url, headers: req.headers, body }) ?? false
      if (!ok) throw new HttpError(401, 'unauthorized', 'Unauthorized.')
      await route(deps, method, url.split('?')[0], res)
    })().catch((err) => sendError(res, err))
  }
}
