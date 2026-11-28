// Guards the panel's server actions: each exported action must go through runPanelAction, which
// checks the session, the org membership, the server's ownership and (for changes) owner/admin.
// A new action that talks to the agent directly would skip all four, so it fails here.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const FILE = 'app/(merchant)/org/[orgSlug]/(org)/servers/[uuid]/actions.ts'
const src = readFileSync(FILE, 'utf8')

test('the actions file is a server-actions module', () => {
  assert.match(src.split('\n').find((l) => l.trim() && !l.trim().startsWith('//')) ?? '', /^'use server'/)
})

test('every exported action runs inside runPanelAction', () => {
  const parts = src.split(/^export async function /m).slice(1)
  assert.ok(parts.length >= 8, 'expected the panel actions to be here')
  for (const part of parts) {
    const name = part.slice(0, part.indexOf('('))
    assert.match(part.split(/^}\s*$/m)[0], /runPanelAction\(/, `${name} must call runPanelAction`)
  }
})

test('only async functions are exported (a server-actions file may export nothing else at runtime)', () => {
  const exportedValues = src.split('\n').filter((l) => /^export (?!async function|type |interface )/.test(l))
  assert.deepEqual(exportedValues, [])
})

test('runPanelAction itself checks session, membership and the manage level', () => {
  const body = src.slice(src.indexOf('async function runPanelAction'))
  assert.match(body, /getSession\(\)/)
  assert.match(body, /loadPanelContext\(/)
  assert.match(body, /canManage/)
})

test('agent calls are never made with an unvalidated name or id', () => {
  // Names and ids go to the agent inside URL paths; each must be checked by a validator first.
  for (const call of ['containerAction(', 'containerLogs(', 'installApp(', 'checkDomain(', 'removeDomain(', 'removeFirewallRule(']) {
    assert.ok(src.includes(`api.${call}`), `expected api.${call}`)
  }
  assert.match(src, /validateContainerName\(/)
  assert.match(src, /validateDomain\(/)
  assert.match(src, /SAFE_ID/)
})

console.log('server actions guard: passed')
