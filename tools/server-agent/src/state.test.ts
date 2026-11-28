import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  AgentConfigError,
  EX_CONFIG,
  clearToken,
  exitCodeFor,
  loadConfig,
  loadNet,
  loadState,
  saveNet,
  saveState,
  startupPlan,
  writeAtomic,
} from './state'

const tmp = () => mkdtempSync(path.join(os.tmpdir(), 'agent-state-'))
const state = { serverUuid: '00000000-0000-0000-0000-000000000001', platformPublicKeys: ['k'] }
const net = { month: '2026-11', lastTx: 5, outBytesMonth: 9 }
const quiet = () => {}

test('state round-trips and is written with mode 0600', () => {
  const dir = tmp()
  assert.equal(loadState(dir, quiet), null)
  saveState(dir, state)
  assert.deepEqual(loadState(dir, quiet), state)
  assert.equal(statSync(path.join(dir, 'state.json')).mode & 0o777, 0o600)
  assert.ok(!existsSync(path.join(dir, 'state.json.tmp')))
})

test('the network counter goes to net.json and never rewrites state.json', () => {
  const dir = tmp()
  saveState(dir, state)
  const before = readFileSync(path.join(dir, 'state.json'), 'utf8')
  const mtime = statSync(path.join(dir, 'state.json')).mtimeMs
  saveNet(dir, net)
  saveNet(dir, { ...net, lastTx: 6 })
  assert.deepEqual(loadNet(dir), { ...net, lastTx: 6 })
  assert.equal(readFileSync(path.join(dir, 'state.json'), 'utf8'), before)
  assert.equal(statSync(path.join(dir, 'state.json')).mtimeMs, mtime)
  assert.equal(statSync(path.join(dir, 'net.json')).mode & 0o777, 0o600)
})

test('migration: an older state.json with a net field seeds the counter once', () => {
  const dir = tmp()
  writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ ...state, net }))
  assert.deepEqual(loadState(dir, quiet), state)
  assert.deepEqual(loadNet(dir), net)
  saveNet(dir, { ...net, outBytesMonth: 100 })
  assert.deepEqual(loadNet(dir), { ...net, outBytesMonth: 100 })
})

test('loadNet is null with nothing saved or a malformed counter', () => {
  const dir = tmp()
  assert.equal(loadNet(dir), null)
  writeFileSync(path.join(dir, 'net.json'), '{"month":"2026-11"')
  assert.equal(loadNet(dir), null)
  writeFileSync(path.join(dir, 'net.json'), JSON.stringify({ month: 1, lastTx: 'x' }))
  assert.equal(loadNet(dir), null)
})

test('loadState refuses an unusable state.json and says so', () => {
  const bad = [
    'not json',
    '{"serverUuid":"00000000-0000-0000-0000-0000000000',
    JSON.stringify({ serverUuid: 'not-a-uuid', platformPublicKeys: ['k'] }),
    JSON.stringify({ serverUuid: state.serverUuid, platformPublicKeys: [] }),
    JSON.stringify({ serverUuid: state.serverUuid, platformPublicKeys: [1] }),
    JSON.stringify({ serverUuid: state.serverUuid, platformPublicKeys: [''] }),
    JSON.stringify({ serverUuid: state.serverUuid }),
    JSON.stringify(null),
    '',
  ]
  for (const text of bad) {
    const dir = tmp()
    writeFileSync(path.join(dir, 'state.json'), text)
    const logged: string[] = []
    assert.equal(loadState(dir, (m) => logged.push(m)), null, text)
    assert.equal(logged.length, 1, text)
    assert.match(logged[0], /state\.json is unreadable or incomplete/)
  }
  // a missing file is the normal first boot: null, nothing logged
  const logged: string[] = []
  assert.equal(loadState(tmp(), (m) => logged.push(m)), null)
  assert.deepEqual(logged, [])
})

test('writeAtomic replaces the file whole and leaves no temp file', () => {
  const dir = path.join(tmp(), 'nested')
  const file = path.join(dir, 'x.json')
  writeAtomic(file, { a: 1 })
  writeAtomic(file, { a: 2 })
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { a: 2 })
  assert.ok(!existsSync(`${file}.tmp`))
  assert.equal(statSync(dir).mode & 0o777, 0o700)
})

test('clearToken removes the token and keeps platformUrl', () => {
  const dir = tmp()
  writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ platformUrl: 'https://p.example', enrolToken: 'secret-tok' }))
  assert.equal(loadConfig(dir)?.enrolToken, 'secret-tok')
  clearToken(dir)
  assert.deepEqual(loadConfig(dir), { platformUrl: 'https://p.example' })
  assert.ok(!readFileSync(path.join(dir, 'config.json'), 'utf8').includes('secret-tok'))
})

test('state.json never holds the token', () => {
  const dir = tmp()
  saveState(dir, state)
  assert.ok(!readFileSync(path.join(dir, 'state.json'), 'utf8').includes('enrolToken'))
})

test('startupPlan', () => {
  const withToken = { platformUrl: 'https://p.example', enrolToken: 't' }
  assert.equal(startupPlan(withToken, state), 'serve')
  assert.equal(startupPlan(withToken, null), 'enrol')
  assert.equal(startupPlan({ platformUrl: 'https://p.example' }, null), 'nothing')
  assert.equal(startupPlan(null, null), 'nothing')
  assert.equal(startupPlan(null, state), 'serve')
})

test('a corrupt state.json after enrolment leads to the nothing plan, not a crash', () => {
  const dir = tmp()
  writeFileSync(path.join(dir, 'state.json'), '{"serverUu')
  writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ platformUrl: 'https://p.example' }))
  assert.equal(startupPlan(loadConfig(dir), loadState(dir, quiet)), 'nothing')
})

test('config problems exit 78, which the unit tells systemd not to restart', () => {
  assert.equal(EX_CONFIG, 78)
  assert.equal(exitCodeFor(new AgentConfigError('x')), 78)
  assert.equal(exitCodeFor(new Error('x')), 1)
  const unit = readFileSync(path.join(import.meta.dirname, '../mcloud-agent.service'), 'utf8')
  assert.match(unit, new RegExp(`^RestartPreventExitStatus=${EX_CONFIG}$`, 'm'))
})
