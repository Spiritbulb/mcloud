import http from 'node:http'
import type { LxdInstance } from './lxd-types.ts'
import { isManaged } from './map.ts'

export interface Lxd {
  listManaged(): Promise<LxdInstance[]>
  create(body: object): Promise<void>
  setState(name: string, action: 'start' | 'stop' | 'restart', force: boolean, timeout: number): Promise<void>
  setConfig(name: string, config: Record<string, string>): Promise<void>
  remove(name: string): Promise<void>
}

type Envelope = { type?: string; metadata?: unknown; operation?: string; error?: string }

export function createSocketLxd(socketPath: string): Lxd {
  function request(method: string, path: string, body?: object): Promise<Envelope> {
    return new Promise((resolve, reject) => {
      const payload = body === undefined ? undefined : JSON.stringify(body)
      const req = http.request(
        {
          socketPath,
          path,
          method,
          headers: {
            host: 'lxd',
            ...(payload === undefined ? {} : { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) }),
          },
        },
        (res) => {
          const chunks: Buffer[] = []
          res.on('data', (c: Buffer) => chunks.push(c))
          res.on('error', reject)
          res.on('end', () => {
            let parsed: Envelope
            try {
              parsed = JSON.parse(Buffer.concat(chunks).toString()) as Envelope
            } catch {
              reject(new Error(`LXD returned a non-JSON response (HTTP ${res.statusCode})`))
              return
            }
            if (parsed === null || typeof parsed !== 'object') {
              reject(new Error('LXD returned an unexpected response'))
              return
            }
            if (parsed.type === 'error') {
              reject(new Error(parsed.error || `LXD error (HTTP ${res.statusCode})`))
              return
            }
            resolve(parsed)
          })
        },
      )
      req.on('error', reject)
      if (payload !== undefined) req.write(payload)
      req.end()
    })
  }

  // Sends a request; if LXD answers with an async operation, waits for it to finish.
  async function run(method: string, path: string, body?: object): Promise<unknown> {
    const res = await request(method, path, body)
    if (res.type !== 'async') return res.metadata
    if (!res.operation) throw new Error('LXD async response without operation')
    const done = await request('GET', `${res.operation}/wait?timeout=600`)
    const meta = (done.metadata ?? {}) as { status?: string; err?: string }
    if (meta.status !== 'Success') throw new Error(meta.err || meta.status || 'LXD operation failed')
    return meta
  }

  const inst = (name: string) => `/1.0/instances/${encodeURIComponent(name)}`

  return {
    async listManaged() {
      const list = await run('GET', '/1.0/instances?recursion=2')
      return Array.isArray(list) ? (list as LxdInstance[]).filter((i) => i.config && isManaged(i)) : []
    },
    async create(body) {
      await run('POST', '/1.0/instances', body)
    },
    async setState(name, action, force, timeout) {
      await run('PUT', `${inst(name)}/state`, { action, force, timeout })
    },
    async setConfig(name, config) {
      await run('PATCH', inst(name), { config })
    },
    async remove(name) {
      await run('DELETE', inst(name))
    },
  }
}
