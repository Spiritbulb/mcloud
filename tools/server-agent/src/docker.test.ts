import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { compareApi, createDockerClient, createBody, demuxLogs, negotiateApiVersion, parseImageRef, toAgentContainer } from './docker'
import { HttpError } from './errors'

// Shaped like an entry of GET /containers/json in the Docker Engine API docs.
const SUMMARY = {
  Id: '8dfafdbc3a40a2f1d4c0b1e0c9e6b5a4d3c2b1a09f8e7d6c5b4a39281706f5e4',
  Names: ['/web'],
  Image: 'nginx:alpine',
  ImageID: 'sha256:d74508fb6632491cea586a1fd7d748dfc5274cd6fdfedee309ecdcbc2bf5cb82',
  Command: 'nginx -g "daemon off;"',
  Created: 1367854155,
  State: 'running',
  Status: 'Up 3 hours',
  Ports: [
    { IP: '0.0.0.0', PrivatePort: 80, PublicPort: 8080, Type: 'tcp' },
    { IP: '::', PrivatePort: 80, PublicPort: 8080, Type: 'tcp' },
    { PrivatePort: 443, Type: 'tcp' },
  ],
  Labels: { 'mcloud.app': 'nginx', 'mcloud.managed': '1' },
  HostConfig: { NetworkMode: 'default' },
  NetworkSettings: { Networks: {} },
  Mounts: [],
}

type Seen = { method: string; url: string; body: string }
type Over = (req: http.IncomingMessage, res: http.ServerResponse, body: string) => boolean

type EngineVersions = { ApiVersion?: string; MinAPIVersion?: string }

async function withEngine(
  over: Over | null,
  fn: (sock: string, seen: Seen[]) => Promise<void>,
  versions: EngineVersions = { ApiVersion: '1.41', MinAPIVersion: '1.12' },
) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fake-docker-'))
  const sock = path.join(dir, 'docker.sock')
  const seen: Seen[] = []
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8')
      const url = req.url ?? ''
      seen.push({ method: req.method ?? '', url, body })
      if (over?.(req, res, body)) return
      // Versioned paths are routed without their "/v1.xx" prefix; tests check the prefix in `seen`.
      const p = url.split('?')[0].replace(/^\/v\d+\.\d+(?=\/)/, '')
      const send = (s: number, b?: unknown) => {
        res.writeHead(s, { 'content-type': 'application/json' })
        res.end(b === undefined ? undefined : JSON.stringify(b))
      }
      if (url === '/version') return send(200, { Version: '27.0.1', ...versions })
      if (p === '/containers/json') return send(200, [SUMMARY])
      if (p.endsWith('/stats')) {
        return send(200, {
          cpu_stats: { cpu_usage: { total_usage: 300 }, system_cpu_usage: 2000, online_cpus: 2 },
          precpu_stats: { cpu_usage: { total_usage: 100 }, system_cpu_usage: 1000 },
          memory_stats: { usage: 5000, stats: { inactive_file: 1000 } },
        })
      }
      if (p === '/images/create') {
        res.writeHead(200)
        return res.end('{"status":"Pulling from library/nginx"}\r\n{"status":"Download complete"}\r\n')
      }
      if (p === '/containers/create') return send(201, { Id: SUMMARY.Id })
      if (p.endsWith('/start')) return send(204)
      if (p.endsWith('/logs')) {
        const frame = (t: number, s: string) => {
          const h = Buffer.alloc(8)
          h[0] = t
          h.writeUInt32BE(Buffer.byteLength(s), 4)
          return Buffer.concat([h, Buffer.from(s)])
        }
        res.writeHead(200)
        return res.end(Buffer.concat([frame(1, 'one\n'), frame(2, 'oops\n'), frame(1, 'three\n')]))
      }
      send(404, { message: 'no such thing at /var/lib/docker/x' })
    })
  })
  await new Promise<void>((r) => server.listen(sock, r))
  try {
    await fn(sock, seen)
  } finally {
    await new Promise((r) => server.close(r))
    await fs.rm(dir, { recursive: true, force: true })
  }
}

test('toAgentContainer maps a Docker summary to the contract shape', () => {
  assert.deepEqual(toAgentContainer(SUMMARY, { cpuPercent: 6, memoryBytes: 4000 }), {
    id: '8dfafdbc3a40',
    name: 'web',
    image: 'nginx:alpine',
    state: 'running',
    status: 'Up 3 hours',
    ports: [{ host: 8080, container: 80, protocol: 'tcp' }],
    cpuPercent: 6,
    memoryBytes: 4000,
    restartCount: 0,
    app: 'nginx',
  })
  const stopped = toAgentContainer({ ...SUMMARY, State: 'dead', Labels: {} })
  assert.equal(stopped.state, 'exited')
  assert.equal(stopped.cpuPercent, 0)
  assert.equal(stopped.app, undefined)
})

test('createBody carries only the allowed fields', () => {
  const body = createBody({ image: 'nginx:alpine', ports: [{ host: 8080, container: 80 }], env: { A: 'b' } }, 'web')
  assert.deepEqual(body, {
    Image: 'nginx:alpine',
    Env: ['A=b'],
    Labels: { 'mcloud.managed': '1' },
    ExposedPorts: { '80/tcp': {} },
    HostConfig: {
      PortBindings: { '80/tcp': [{ HostPort: '8080' }] },
      RestartPolicy: { Name: 'unless-stopped' },
    },
  })
})

test('demuxLogs splits frames into lines', () => {
  const frame = (t: number, s: string) => {
    const h = Buffer.alloc(8)
    h[0] = t
    h.writeUInt32BE(Buffer.byteLength(s), 4)
    return Buffer.concat([h, Buffer.from(s)])
  }
  assert.deepEqual(demuxLogs(Buffer.concat([frame(1, 'a\nb\n'), frame(2, 'c\n')])), ['a', 'b', 'c'])
  assert.deepEqual(demuxLogs(Buffer.from('plain text\nline two\n')), ['plain text', 'line two'])
  assert.deepEqual(demuxLogs(Buffer.alloc(0)), [])
})

test('parseImageRef handles tags, registry ports and digests', () => {
  assert.deepEqual(parseImageRef('nginx'), { repo: 'nginx', tag: 'latest' })
  assert.deepEqual(parseImageRef('nginx:alpine'), { repo: 'nginx', tag: 'alpine' })
  assert.deepEqual(parseImageRef('localhost:5000/app'), { repo: 'localhost:5000/app', tag: 'latest' })
  assert.deepEqual(parseImageRef('reg.io:5000/org/app:1.2'), { repo: 'reg.io:5000/org/app', tag: '1.2' })
  const d = 'sha256:' + 'a'.repeat(64)
  assert.deepEqual(parseImageRef(`ghcr.io/o/a@${d}`), { repo: 'ghcr.io/o/a', tag: d })
  assert.deepEqual(parseImageRef(`ghcr.io/o/a:1@${d}`), { repo: 'ghcr.io/o/a', tag: d })
})

test('version and list against a fake Engine', async () => {
  await withEngine(null, async (sock, seen) => {
    const docker = createDockerClient(sock)
    assert.deepEqual(await docker.version(), { running: true, version: '27.0.1' })
    const list = await docker.list()
    assert.equal(list.length, 1)
    assert.equal(list[0].name, 'web')
    assert.equal(list[0].memoryBytes, 4000)
    assert.equal(list[0].cpuPercent, 40)
    assert.ok(seen.some((s) => s.url.startsWith('/v1.41/containers/8dfafdbc3a40') && s.url.includes('stream=false')))
  })
})

test('no previous CPU sample (one-shot) gives cpuPercent 0, memory still reported', async () => {
  for (const precpu of [{}, { cpu_usage: { total_usage: 0 }, system_cpu_usage: 0 }]) {
    const over: Over = (req, res) => {
      if (req.url?.includes('/stats')) {
        res.writeHead(200)
        res.end(JSON.stringify({
          cpu_stats: { cpu_usage: { total_usage: 300 }, system_cpu_usage: 2000, online_cpus: 2 },
          precpu_stats: precpu,
          memory_stats: { usage: 5000, stats: { inactive_file: 1000 } },
        }))
        return true
      }
      return false
    }
    await withEngine(over, async (sock) => {
      const [c] = await createDockerClient(sock).list()
      assert.equal(c.cpuPercent, 0)
      assert.equal(c.memoryBytes, 4000)
    })
  }
})

test('stopped containers get no stats request', async () => {
  const over: Over = (req, res) => {
    if (req.url?.startsWith('/v1.41/containers/json')) {
      res.writeHead(200)
      res.end(JSON.stringify([{ ...SUMMARY, State: 'exited', Ports: [] }]))
      return true
    }
    return false
  }
  await withEngine(over, async (sock, seen) => {
    const list = await createDockerClient(sock).list()
    assert.equal(list[0].cpuPercent, 0)
    assert.equal(list[0].memoryBytes, 0)
    assert.ok(!seen.some((s) => s.url.includes('/stats')))
  })
})

test('run pulls, then creates with only the allowed fields, then starts', async () => {
  await withEngine(null, async (sock, seen) => {
    const c = await createDockerClient(sock).run({
      image: 'nginx:alpine',
      name: 'web',
      ports: [{ host: 8080, container: 80 }],
      env: { A: 'b' },
    })
    assert.equal(c.name, 'web')
    const order = seen.map((s) => `${s.method} ${s.url.split('?')[0]}`)
    const pull = order.indexOf('POST /v1.41/images/create')
    const create = order.indexOf('POST /v1.41/containers/create')
    assert.ok(pull >= 0 && create > pull)
    assert.ok(order.indexOf(`POST /v1.41/containers/${SUMMARY.Id}/start`) > create)
    assert.equal(seen[pull].url, '/v1.41/images/create?fromImage=nginx&tag=alpine')
    const createReq = seen[create]
    assert.equal(createReq.url, '/v1.41/containers/create?name=web')
    const sent = JSON.parse(createReq.body)
    assert.deepEqual(Object.keys(sent).sort(), ['Env', 'ExposedPorts', 'HostConfig', 'Image', 'Labels'])
    assert.deepEqual(Object.keys(sent.HostConfig).sort(), ['PortBindings', 'RestartPolicy'])
    for (const bad of ['Privileged', 'NetworkMode', 'Binds', 'CapAdd']) {
      assert.ok(!createReq.body.includes(bad), bad)
    }
  })
})

test('a pull stream that carries an error fails with a customer message', async () => {
  const over: Over = (req, res) => {
    if (req.url?.startsWith('/v1.41/images/create')) {
      res.writeHead(200)
      res.end('{"status":"Pulling"}\n{"error":"pull access denied for x at /var/lib/docker","errorDetail":{"message":"x"}}\n')
      return true
    }
    return false
  }
  await withEngine(over, async (sock, seen) => {
    await assert.rejects(
      createDockerClient(sock).run({ image: 'x', name: 'x', ports: [], env: {} }),
      (e: unknown) => {
        assert.ok(e instanceof HttpError)
        assert.ok(!e.message.includes('/var'))
        assert.equal(e.message, "Couldn't download that image.")
        return true
      },
    )
    assert.ok(!seen.some((s) => s.url.includes('containers/create')))
  })
})

test('logs demux two stdout and one stderr frame into 3 lines', async () => {
  await withEngine(null, async (sock, seen) => {
    assert.deepEqual(await createDockerClient(sock).logs('web', 50), ['one', 'oops', 'three'])
    assert.ok(seen.some((x) => x.url.startsWith('/v1.41/containers/web/logs') && x.url.includes('tail=50')))
  })
})

test('action and remove call the Engine; 304 is fine; 404 is not_found', async () => {
  const over: Over = (req, res) => {
    if (req.url?.includes('/containers/stopped/stop')) {
      res.writeHead(304)
      res.end()
      return true
    }
    if (req.url?.includes('/containers/gone')) {
      res.writeHead(404, { 'content-type': 'application/json' })
      res.end('{"message":"No such container: gone at /var/lib/docker"}')
      return true
    }
    if (req.method === 'DELETE') {
      res.writeHead(204)
      res.end()
      return true
    }
    return false
  }
  await withEngine(over, async (sock, seen) => {
    const docker = createDockerClient(sock)
    await docker.action('stopped', 'stop')
    await docker.remove('web')
    assert.ok(seen.some((s) => s.method === 'DELETE' && s.url.startsWith('/v1.41/containers/web?') && s.url.includes('force=true')))
    await assert.rejects(docker.action('gone', 'start'), (e: unknown) => {
      assert.ok(e instanceof HttpError)
      assert.equal(e.status, 404)
      assert.equal(e.code, 'not_found')
      assert.ok(!e.message.includes('/var'))
      return true
    })
  })
})

test('a 409 on create is a conflict', async () => {
  const over: Over = (req, res) => {
    if (req.url?.startsWith('/v1.41/containers/create')) {
      res.writeHead(409, { 'content-type': 'application/json' })
      res.end('{"message":"Conflict. The container name \\"/web\\" is already in use by container abc"}')
      return true
    }
    return false
  }
  await withEngine(over, async (sock) => {
    await assert.rejects(createDockerClient(sock).run({ image: 'nginx', name: 'web', ports: [], env: {} }), (e: unknown) => {
      assert.ok(e instanceof HttpError)
      assert.equal(e.status, 409)
      assert.equal(e.code, 'conflict')
      assert.ok(!e.message.includes('abc'))
      return true
    })
  })
})

test('missing socket: version() is null, list() is 503 docker_unavailable', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'no-docker-'))
  try {
    const docker = createDockerClient(path.join(dir, 'nope.sock'))
    assert.equal(await docker.version(), null)
    await assert.rejects(docker.list(), (e: unknown) => {
      assert.ok(e instanceof HttpError)
      assert.equal(e.status, 503)
      assert.equal(e.code, 'docker_unavailable')
      assert.equal(e.message, 'Docker is not running on this server.')
      return true
    })
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('socket present but not answering: version() is { running: false }', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dead-docker-'))
  const sock = path.join(dir, 'docker.sock')
  const net = await import('node:net')
  const server = net.createServer((s) => s.destroy())
  await new Promise<void>((r) => server.listen(sock, r))
  try {
    assert.deepEqual(await createDockerClient(sock).version(), { running: false })
  } finally {
    await new Promise((r) => server.close(r))
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('compareApi compares major.minor numerically', () => {
  assert.ok(compareApi('1.9', '1.41') < 0)
  assert.ok(compareApi('1.44', '1.41') > 0)
  assert.equal(compareApi('1.41', '1.41'), 0)
  assert.ok(compareApi('2.0', '1.99') > 0)
})

test('negotiateApiVersion raises to the minimum and caps at the maximum', () => {
  assert.equal(negotiateApiVersion({ ApiVersion: '1.47', MinAPIVersion: '1.44' }), '1.44')
  assert.equal(negotiateApiVersion({ ApiVersion: '1.41', MinAPIVersion: '1.12' }), '1.41')
  assert.equal(negotiateApiVersion({ ApiVersion: '1.40', MinAPIVersion: '1.12' }), '1.40')
  assert.equal(negotiateApiVersion({ ApiVersion: '1.43' }), '1.41')
  assert.equal(negotiateApiVersion({}), '1.41')
  assert.equal(negotiateApiVersion({ ApiVersion: '1.20' }), null) // below the default minimum 1.24
  assert.equal(negotiateApiVersion({ ApiVersion: '1.30', MinAPIVersion: '1.44' }), null)
})

for (const [versions, want] of [
  [{ ApiVersion: '1.47', MinAPIVersion: '1.44' }, '/v1.44'],
  [{ ApiVersion: '1.41', MinAPIVersion: '1.12' }, '/v1.41'],
  [{ ApiVersion: '1.40', MinAPIVersion: '1.12' }, '/v1.40'],
] as const) {
  test(`Engine Min ${versions.MinAPIVersion} / Api ${versions.ApiVersion}: paths use ${want}`, async () => {
    await withEngine(null, async (sock, seen) => {
      const docker = createDockerClient(sock)
      await docker.list()
      await docker.logs('web', 5)
      const versioned = seen.filter((x) => x.url !== '/version')
      assert.ok(versioned.length >= 3)
      for (const x of versioned) assert.ok(x.url.startsWith(`${want}/`), x.url)
      // negotiated once and cached
      assert.equal(seen.filter((x) => x.url === '/version').length, 1)
    }, versions)
  })
}

test('an Engine with no usable version is a 503 docker_unavailable with a customer message', async () => {
  await withEngine(null, async (sock, seen) => {
    const docker = createDockerClient(sock)
    assert.deepEqual(await docker.version(), { running: true, version: '27.0.1' })
    await assert.rejects(docker.list(), (e: unknown) => {
      assert.ok(e instanceof HttpError)
      assert.equal(e.status, 503)
      assert.equal(e.code, 'docker_unavailable')
      assert.match(e.message, /isn't supported/)
      return true
    })
    assert.ok(!seen.some((x) => x.url.includes('/containers/')))
  }, { ApiVersion: '1.30', MinAPIVersion: '1.44' })
})

test('an Engine that refuses the negotiated version anyway is a 503 and is negotiated again', async () => {
  let refuse = true
  const over: Over = (req, res) => {
    if (refuse && req.url !== '/version') {
      res.writeHead(400, { 'content-type': 'application/json' })
      res.end('{"message":"client version 1.41 is too old. Minimum supported API version is 1.44, please upgrade your client to a newer version"}')
      return true
    }
    return false
  }
  await withEngine(over, async (sock, seen) => {
    const docker = createDockerClient(sock)
    await assert.rejects(docker.list(), (e: unknown) => e instanceof HttpError && e.status === 503 && e.code === 'docker_unavailable')
    refuse = false
    await docker.list()
    assert.equal(seen.filter((x) => x.url === '/version').length, 2)
  })
})

test('after a socket error the next call negotiates again (Docker upgraded)', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'renego-docker-'))
  const sock = path.join(dir, 'docker.sock')
  let versions = { ApiVersion: '1.41', MinAPIVersion: '1.12' }
  const seen: string[] = []
  const start = () => {
    const server = http.createServer((req, res) => {
      seen.push(req.url ?? '')
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(req.url === '/version' ? JSON.stringify({ Version: 'x', ...versions }) : '[]')
    })
    return new Promise<http.Server>((r) => server.listen(sock, () => r(server)))
  }
  try {
    const docker = createDockerClient(sock)
    let server = await start()
    await docker.list()
    server.closeAllConnections()
    await new Promise((r) => server.close(r))
    await assert.rejects(docker.list(), (e: unknown) => e instanceof HttpError && e.code === 'docker_unavailable')
    versions = { ApiVersion: '1.47', MinAPIVersion: '1.44' }
    server = await start()
    await docker.list()
    server.closeAllConnections()
    await new Promise((r) => server.close(r))
    assert.deepEqual(seen.filter((u) => u !== '/version'), ['/v1.41/containers/json?all=1', '/v1.44/containers/json?all=1'])
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
})
