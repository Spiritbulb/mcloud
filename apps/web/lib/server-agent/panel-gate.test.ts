import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ALL_FEATURES } from '@mcloud/agent-protocol/features'
import { panelSources, sectionPath, serverNav, type PanelSources } from './panel-gate.ts'

const health = (features?: readonly string[]) =>
  ({ version: 't', uptimeSeconds: 1, docker: { installed: true, running: true, version: '27' }, ...(features ? { features } : {}) }) as never

const GO_AGENT = health(['stats', 'containers', 'update'])
const BASE = '/org/acme/servers/u-1'
const ids = (s: PanelSources) => serverNav(BASE, s).flatMap((sec) => sec.items.map((i) => i.id))

test('production with the Go agent: Overview, Apps and Settings only, nothing sample', () => {
  const s = panelSources({ panelEnabled: true, health: GO_AGENT, preview: false })
  assert.deepEqual(ids(s), ['overview', 'apps', 'settings'])
  assert.ok(serverNav(BASE, s).every((sec) => sec.items.every((i) => !i.badge)))
})

test('preview (staging) fills what the agent cannot back with sample sections, badged', () => {
  const s = panelSources({ panelEnabled: true, health: GO_AGENT, preview: true })
  assert.equal(s.apps, 'live')
  assert.equal(s.domains, 'sample')
  assert.equal(s.firewall, 'sample')
  assert.deepEqual(ids(s), ['overview', 'metrics', 'logs', 'console', 'apps', 'domains', 'firewall', 'backups', 'settings'])
  const items = serverNav(BASE, s).flatMap((sec) => sec.items)
  assert.equal(items.find((i) => i.id === 'apps')?.badge, undefined)
  for (const id of ['metrics', 'logs', 'console', 'domains', 'firewall', 'backups']) {
    assert.equal(items.find((i) => i.id === id)?.badge, 'Sample', id)
  }
})

test('an agent that backs domains and firewall makes them live, in preview or not', () => {
  for (const preview of [true, false]) {
    const s = panelSources({ panelEnabled: true, health: health([...ALL_FEATURES]), preview })
    assert.equal(s.domains, 'live')
    assert.equal(s.firewall, 'live')
  }
})

test('a health reply without features means everything is live', () => {
  const s = panelSources({ panelEnabled: true, health: health(), preview: false })
  assert.deepEqual([s.apps, s.domains, s.firewall], ['live', 'live', 'live'])
})

test('an unreachable or stopped agent keeps Apps (the page explains), domains and firewall drop to sample or hide', () => {
  assert.equal(panelSources({ panelEnabled: true, health: null, preview: false }).apps, 'live')
  assert.equal(panelSources({ panelEnabled: true, health: null, preview: false }).domains, null)
  assert.equal(panelSources({ panelEnabled: true, health: null, preview: true }).domains, 'sample')
})

test('an agent without containers or apps has no Apps section', () => {
  assert.equal(panelSources({ panelEnabled: true, health: health(['stats']), preview: true }).apps, null)
})

test('no agent: no Apps, and only the preview shows the sample sections', () => {
  assert.deepEqual(ids(panelSources({ panelEnabled: false, health: null, preview: false })), ['overview', 'settings'])
  assert.ok(ids(panelSources({ panelEnabled: false, health: null, preview: true })).includes('firewall'))
})

test('every item links under the server, and the overview is the server itself', () => {
  const s = panelSources({ panelEnabled: true, health: GO_AGENT, preview: true })
  for (const item of serverNav(BASE, s).flatMap((sec) => sec.items)) {
    assert.equal(item.href, sectionPath(BASE, item.id as never))
  }
  assert.equal(sectionPath(BASE, 'overview'), BASE)
  assert.equal(sectionPath(BASE, 'firewall'), `${BASE}/firewall`)
})

test('empty groups are dropped', () => {
  const nav = serverNav(BASE, panelSources({ panelEnabled: false, health: null, preview: false }))
  assert.ok(nav.every((sec) => sec.items.length > 0))
})
