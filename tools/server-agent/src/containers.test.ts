import test from 'node:test'
import assert from 'node:assert/strict'
import type { AgentContainer } from '@mcloud/agent-protocol/types'
import { containerRoutes, slugFromImage } from './containers'
import { HttpError } from './errors'
import type { DockerClient } from './types'

const web: AgentContainer = {
  id: 'abc', name: 'web', image: 'nginx', state: 'running', status: 'Up',
  ports: [{ host: 8080, container: 80, protocol: 'tcp' }], cpuPercent: 0, memoryBytes: 0, restartCount: 0,
}

function stub() {
  const calls: string[] = []
  const docker: DockerClient = {
    version: async () => ({ running: true }),
    list: async () => [web],
    run: async (input) => {
      calls.push(`run ${input.name}`)
      return { ...web, name: input.name ?? '', image: input.image }
    },
    action: async (n, a) => { calls.push(`${a} ${n}`) },
    remove: async (n) => { calls.push(`remove ${n}`) },
    logs: async (n, tail) => { calls.push(`logs ${n} ${tail}`); return ['a'] },
  }
  return { docker, calls, routes: containerRoutes(docker) }
}

const post = (body: unknown) => JSON.stringify(body)
const run = (routes: ReturnType<typeof containerRoutes>, body: unknown) =>
  routes('POST', '/v1/containers', new URLSearchParams(), post(body))

async function rejection(p: Promise<unknown>): Promise<HttpError> {
  try {
    await p
  } catch (e) {
    assert.ok(e instanceof HttpError)
    return e
  }
  assert.fail('expected a rejection')
}

test('non-container paths are not handled', async () => {
  const { routes } = stub()
  assert.equal(await routes('GET', '/v1/health', new URLSearchParams(), ''), null)
})

test('list returns the containers', async () => {
  const { routes } = stub()
  assert.deepEqual(await routes('GET', '/v1/containers', new URLSearchParams(), ''), { status: 200, body: { containers: [web] } })
})

test('host port 22 is 400 invalid', async () => {
  const { routes } = stub()
  const e = await rejection(run(routes, { image: 'nginx', ports: [{ host: 22, container: 22 }], env: {} }))
  assert.equal(e.status, 400)
  assert.equal(e.code, 'invalid')
})

test('a port already published by another container is 409 and names it', async () => {
  const { routes } = stub()
  const e = await rejection(run(routes, { image: 'nginx', name: 'other', ports: [{ host: 8080, container: 80 }], env: {} }))
  assert.equal(e.status, 409)
  assert.equal(e.code, 'conflict')
  assert.ok(e.message.includes('web'))
})

test('a taken name is 409', async () => {
  const { routes } = stub()
  const e = await rejection(run(routes, { image: 'nginx', name: 'web', ports: [], env: {} }))
  assert.equal(e.status, 409)
})

test('a bad name is 400', async () => {
  const { routes } = stub()
  const e = await rejection(run(routes, { image: 'nginx', name: '-x', ports: [], env: {} }))
  assert.equal(e.status, 400)
  assert.equal(e.code, 'invalid')
})

test('a malformed body is 400', async () => {
  const { routes } = stub()
  for (const body of ['not json', '[]', post({ image: 5 }), post({ image: 'nginx', env: { A: 1 } }), post({ image: 'nginx', ports: 'x' })]) {
    const e = await rejection(routes('POST', '/v1/containers', new URLSearchParams(), body))
    assert.equal(e.status, 400)
  }
})

test('a valid run returns { container } and defaults the name from the image', async () => {
  const { routes, calls } = stub()
  const res = await run(routes, { image: 'ghcr.io/org/app:1', ports: [{ host: 9000, container: 80 }], env: { A: 'b' } })
  assert.equal(res?.status, 200)
  assert.equal((res?.body as { container: AgentContainer }).container.name, 'app')
  assert.deepEqual(calls, ['run app'])
})

test('slugFromImage', () => {
  assert.equal(slugFromImage('nginx:alpine'), 'nginx')
  assert.equal(slugFromImage('ghcr.io/org/app:1'), 'app')
  assert.equal(slugFromImage('reg.io:5000/org/My_App@sha256:' + 'a'.repeat(64)), 'my_app')
  assert.equal(slugFromImage('library/' + 'x'.repeat(100)), 'x'.repeat(63))
})

test('start, stop, restart and delete', async () => {
  const { routes, calls } = stub()
  for (const a of ['start', 'stop', 'restart']) {
    assert.deepEqual(await routes('POST', `/v1/containers/web/${a}`, new URLSearchParams(), ''), { status: 204 })
  }
  assert.deepEqual(await routes('DELETE', '/v1/containers/web', new URLSearchParams(), ''), { status: 204 })
  assert.deepEqual(calls, ['start web', 'stop web', 'restart web', 'remove web'])
})

test('logs: default tail 200, range 1 to 1000', async () => {
  const { routes, calls } = stub()
  assert.deepEqual(await routes('GET', '/v1/containers/web/logs', new URLSearchParams(), ''), { status: 200, body: { lines: ['a'] } })
  await routes('GET', '/v1/containers/web/logs', new URLSearchParams('tail=1000'), '')
  assert.deepEqual(calls, ['logs web 200', 'logs web 1000'])
  for (const tail of ['5000', '0', '-1', 'abc', '1.5']) {
    const e = await rejection(routes('GET', '/v1/containers/web/logs', new URLSearchParams({ tail }), ''))
    assert.equal(e.status, 400)
  }
})

test('a bad container name in the path is 400', async () => {
  const { routes } = stub()
  assert.equal((await rejection(routes('DELETE', '/v1/containers/-x', new URLSearchParams(), ''))).status, 400)
})
