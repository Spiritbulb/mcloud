import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ALL_FEATURES } from '@mcloud/agent-protocol/features'
import { panelTabs } from './panel-gate.ts'

const health = (features?: readonly string[]) =>
  ({ version: 't', uptimeSeconds: 1, docker: { installed: true, running: true, version: '27' }, ...(features ? { features } : {}) }) as never

test("this agent's features (stats, containers) offer the apps tab only", () => {
  assert.deepEqual(panelTabs(health(['stats', 'containers'])), { apps: true, network: false })
})

test('mock health (every feature) offers both tabs', () => {
  assert.deepEqual(panelTabs(health([...ALL_FEATURES])), { apps: true, network: true })
})

test('a health reply without features means everything', () => {
  assert.deepEqual(panelTabs(health()), { apps: true, network: true })
})

test('each feature opens only its own tab', () => {
  assert.deepEqual(panelTabs(health(['apps'])), { apps: true, network: false })
  assert.deepEqual(panelTabs(health(['domains'])), { apps: false, network: true })
  assert.deepEqual(panelTabs(health(['firewall'])), { apps: false, network: true })
  assert.deepEqual(panelTabs(health(['stats'])), { apps: false, network: false })
})

test('no health (agent unreachable) offers no tabs', () => {
  assert.deepEqual(panelTabs(null), { apps: false, network: false })
})

console.log('panel gate: passed')
