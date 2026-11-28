import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { clearToken, loadConfig, loadState, saveState, startupPlan } from './state'

const tmp = () => mkdtempSync(path.join(os.tmpdir(), 'agent-state-'))
const state = { serverUuid: '00000000-0000-0000-0000-000000000001', platformPublicKeys: ['k'] }

test('state round-trips and is written with mode 0600', () => {
  const dir = tmp()
  assert.equal(loadState(dir), null)
  saveState(dir, { ...state, net: { month: '2026-11', lastTx: 5, outBytesMonth: 9 } })
  assert.deepEqual(loadState(dir), { ...state, net: { month: '2026-11', lastTx: 5, outBytesMonth: 9 } })
  assert.equal(statSync(path.join(dir, 'state.json')).mode & 0o777, 0o600)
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
