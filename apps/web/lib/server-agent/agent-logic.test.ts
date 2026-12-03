import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  attentionItems,
  containerStateLabel,
  containerTone,
  dnsStatusView,
  formatDay,
  httpsStatusView,
  sourceLabel,
  formatBytes,
  formatPorts,
  parseEnvText,
  percentOf,
} from './agent-logic.ts'
import type { AgentContainer, AgentDomain } from './types.ts'

const UUID = '00aa11bb-2222-4333-8444-555566667777'
const NOW = Date.parse('2026-11-28T09:00:00Z')

// ---- Formatting ----

test('bytes read in the largest sensible unit', () => {
  assert.equal(formatBytes(0), '0 B')
  assert.equal(formatBytes(512), '512 B')
  assert.equal(formatBytes(1536), '1.5 KB')
  assert.equal(formatBytes(4 * 1024 ** 3), '4.0 GB')
  assert.equal(formatBytes(120 * 1024 ** 2), '120 MB')
  assert.equal(formatBytes(-5), '0 B')
  assert.equal(formatBytes(Number.NaN), '0 B')
})

test('percentOf clamps and survives a zero total', () => {
  assert.equal(percentOf(1, 4), 25)
  assert.equal(percentOf(5, 4), 100)
  assert.equal(percentOf(1, 0), 0)
})

test('containers map to a badge tone; unknown-ish states stay neutral', () => {
  assert.equal(containerTone('running'), 'success')
  assert.equal(containerTone('restarting'), 'warning')
  assert.equal(containerTone('exited'), 'neutral')
})

test('ports print compactly', () => {
  assert.equal(formatPorts([]), 'None')
  assert.equal(formatPorts([{ host: 3000, container: 3000 }]), '3000')
  assert.equal(formatPorts([{ host: 8080, container: 80 }, { host: 5432, container: 5432 }]), '8080→80, 5432')
})

test('status labels are plain words, and every state has one', () => {
  for (const s of ['running', 'restarting', 'exited', 'paused', 'created'] as const) assert.ok(containerStateLabel(s).length > 0)
  assert.equal(containerStateLabel('exited'), 'Stopped')
  assert.deepEqual(dnsStatusView('ok'), { tone: 'success', label: 'Points here' })
  assert.deepEqual(dnsStatusView('mismatch'), { tone: 'danger', label: 'Points elsewhere' })
  assert.equal(dnsStatusView('pending').tone, 'warning')
  assert.deepEqual(httpsStatusView('failed'), { tone: 'danger', label: 'Failed' })
  assert.equal(httpsStatusView('pending').tone, 'neutral')
  assert.equal(sourceLabel('anywhere'), 'Anywhere')
  assert.equal(sourceLabel('41.80.0.0/16'), '41.80.0.0/16')
})

test('dates print the same on the server and in the browser', () => {
  assert.equal(formatDay('2027-02-01T00:00:00Z'), '1 Feb 2027')
  assert.equal(formatDay('2026-12-31T23:59:59Z'), '31 Dec 2026')
  assert.equal(formatDay(undefined), '')
  assert.equal(formatDay('not a date'), '')
})

test('env text: NAME=value per line, comments and blanks ignored', () => {
  const r = parseEnvText('# db\nPOSTGRES_USER=app\n\nPOSTGRES_PASSWORD = has=equals and spaces \n')
  assert.equal(r.error, null)
  assert.deepEqual(r.env, { POSTGRES_USER: 'app', POSTGRES_PASSWORD: 'has=equals and spaces' })
})

test('env text: bad lines say which line and why', () => {
  assert.match(parseEnvText('NOEQUALS').error ?? '', /Line 1/)
  assert.match(parseEnvText('OK=1\n1BAD=2').error ?? '', /Line 2/)
  assert.match(parseEnvText('A=1\nA=2').error ?? '', /set twice/)
  assert.match(parseEnvText(Array.from({ length: 51 }, (_, i) => `K${i}=v`).join('\n')).error ?? '', /at most 50/)
  assert.deepEqual(parseEnvText('').env, {})
})

// ---- Attention ----

const container = (over: Partial<AgentContainer>): AgentContainer => ({
  id: 'c1', name: 'app', image: 'x', state: 'running', status: 'Up', ports: [], cpuPercent: 0, memoryBytes: 0, restartCount: 0, ...over,
})
const domain = (over: Partial<AgentDomain>): AgentDomain => ({
  domain: 'shop.example.co.ke',
  target: { container: 'app', port: 3000 },
  dns: { status: 'ok', expectedIp: '203.0.113.24', foundIps: ['203.0.113.24'] },
  https: { status: 'active', expiresAt: '2027-02-01T00:00:00Z' },
  ...over,
})
const BASE = '/org/acme/servers/' + UUID

test('a healthy server has nothing to flag', () => {
  assert.deepEqual(attentionItems({ health: { version: '1', uptimeSeconds: 1, docker: { installed: true, running: true } }, containers: [container({})], domains: [domain({})], now: NOW, basePath: BASE }), [])
})

test('a restarting container, a stopped Docker and a failing certificate are flagged with links', () => {
  const items = attentionItems({
    health: { version: '1', uptimeSeconds: 1, docker: { installed: true, running: false } },
    containers: [container({ name: 'n8n', state: 'restarting' }), container({ name: 'db', state: 'exited' })],
    domains: [domain({ https: { status: 'failed', error: 'Let’s Encrypt could not reach the server' } })],
    now: NOW,
    basePath: BASE,
  })
  assert.deepEqual(items.map((i) => i.id), ['docker-down', 'restarting-n8n', 'https-shop.example.co.ke'])
  assert.equal(items[1].href, `${BASE}/apps`)
  assert.equal(items[2].href, `${BASE}/domains`)
  assert.equal(items[2].detail, 'Let’s Encrypt could not reach the server')
})

test('certificates are flagged only inside the warning window, with the right wording', () => {
  const at = (iso: string) => attentionItems({ containers: [], domains: [domain({ https: { status: 'active', expiresAt: iso } })], now: NOW, basePath: BASE })
  assert.equal(at('2026-12-28T09:00:00Z').length, 0)
  assert.match(String(at('2026-12-07T09:00:00Z')[0].title), /expires in 9 days/)
  assert.match(String(at('2026-11-29T10:00:00Z')[0].title), /expires in 1 day$/)
  assert.match(String(at('2026-11-20T09:00:00Z')[0].title), /has expired/)
  assert.equal(attentionItems({ containers: [], domains: [domain({ https: { status: 'active', expiresAt: 'not a date' } })], now: NOW, basePath: BASE }).length, 0)
})

test('DNS pointing elsewhere is flagged; DNS still pending is not (that is normal right after adding a domain)', () => {
  const wrong = attentionItems({ containers: [], domains: [domain({ dns: { status: 'mismatch', expectedIp: '203.0.113.24', foundIps: ['198.51.100.9'] } })], now: NOW, basePath: BASE })
  assert.equal(wrong.length, 1)
  assert.match(wrong[0].detail ?? '', /198\.51\.100\.9, not 203\.0\.113\.24/)
  const pending = attentionItems({ containers: [], domains: [domain({ dns: { status: 'pending', expectedIp: '203.0.113.24', foundIps: [] }, https: { status: 'pending' } })], now: NOW, basePath: BASE })
  assert.equal(pending.length, 0)
})

console.log('server-agent logic: passed')
