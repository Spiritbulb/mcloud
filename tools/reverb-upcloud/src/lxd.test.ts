import test, { before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createSocketLxd } from './lxd.ts'

type Seen = { method: string; url: string; body: unknown }
type Reply = { status?: number; body: string }

const sock = path.join(os.tmpdir(), `lxd-test-${process.pid}-${Date.now()}.sock`)
let seen: Seen[] = []
let routes: Record<string, Reply> = {}
let server: http.Server

before(async () => {
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString()
      seen.push({ method: req.method ?? '', url: req.url ?? '', body: raw ? JSON.parse(raw) : undefined })
      const r = routes[`${req.method} ${req.url}`] ?? { status: 404, body: '{"type":"error","error":"no route","error_code":404}' }
      res.writeHead(r.status ?? 200, { 'content-type': 'application/json' })
      res.end(r.body)
    })
  })
  await new Promise<void>((resolve) => server.listen(sock, resolve))
})

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
  fs.rmSync(sock, { force: true })
})

beforeEach(() => {
  seen = []
  routes = {}
})

const lxd = () => createSocketLxd(sock)
const sync = (metadata: unknown): Reply => ({ body: JSON.stringify({ type: 'sync', metadata }) })
const async_ = (id: string): Reply => ({ status: 202, body: JSON.stringify({ type: 'async', operation: `/1.0/operations/${id}` }) })
const wait = (id: string, status: string, err = ''): Reply => sync({ status, err })

test('listManaged ignores instances without user.upcloud.uuid', async () => {
  routes['GET /1.0/instances?recursion=2'] = sync([
    { name: 'up-3f2a9c1e', status: 'Running', config: { 'user.upcloud.uuid': 'u1' } },
    { name: 'other', status: 'Running', config: {} },
  ])
  const list = await lxd().listManaged()
  assert.deepEqual(list.map((i) => i.name), ['up-3f2a9c1e'])
})

test('async operation resolves on Success after waiting', async () => {
  routes['POST /1.0/instances'] = async_('abc')
  routes['GET /1.0/operations/abc/wait?timeout=600'] = wait('abc', 'Success')
  await lxd().create({ name: 'x' })
  assert.deepEqual(seen.map((s) => `${s.method} ${s.url}`), ['POST /1.0/instances', 'GET /1.0/operations/abc/wait?timeout=600'])
  assert.deepEqual(seen[0].body, { name: 'x' })
})

test('async operation rejects with err on Failure', async () => {
  routes['DELETE /1.0/instances/a'] = async_('f1')
  routes['GET /1.0/operations/f1/wait?timeout=600'] = wait('f1', 'Failure', 'disk exploded')
  await assert.rejects(lxd().remove('a'), { message: 'disk exploded' })
})

test('async operation rejects with status when Cancelled without err', async () => {
  routes['DELETE /1.0/instances/a'] = async_('c1')
  routes['GET /1.0/operations/c1/wait?timeout=600'] = wait('c1', 'Cancelled')
  await assert.rejects(lxd().remove('a'), { message: 'Cancelled' })
})

test('error response rejects with LXD message', async () => {
  routes['DELETE /1.0/instances/a'] = { status: 404, body: '{"type":"error","error":"not found","error_code":404}' }
  await assert.rejects(lxd().remove('a'), { message: 'not found' })
})

test('setConfig PATCHes config with encoded name', async () => {
  routes['PATCH /1.0/instances/up%20x'] = sync({})
  await lxd().setConfig('up x', { 'user.upcloud.title': 't' })
  assert.deepEqual(seen[0].body, { config: { 'user.upcloud.title': 't' } })
})

test('setState PUTs action, force and timeout', async () => {
  routes['PUT /1.0/instances/a/state'] = async_('s1')
  routes['GET /1.0/operations/s1/wait?timeout=600'] = wait('s1', 'Success')
  await lxd().setState('a', 'stop', true, 30)
  assert.equal(seen[0].method, 'PUT')
  assert.deepEqual(seen[0].body, { action: 'stop', force: true, timeout: 30 })
})

test('non-JSON body rejects', async () => {
  routes['GET /1.0/instances?recursion=2'] = { body: '<html>nope</html>' }
  await assert.rejects(lxd().listManaged())
})

test('unreachable socket rejects', async () => {
  await assert.rejects(createSocketLxd(sock + '.missing').listManaged())
})
