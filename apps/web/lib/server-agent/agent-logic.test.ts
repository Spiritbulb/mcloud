import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import {
  AGENT_PORT_DEFAULT,
  attentionItems,
  checkFirewallRule,
  containerStateLabel,
  containerTone,
  dnsStatusView,
  formatDay,
  httpsStatusView,
  sourceLabel,
  formatBytes,
  formatPorts,
  normalizeDomain,
  parseEnvText,
  percentOf,
  validateContainerName,
  validateDomain,
  validateFirewallSource,
  validateHostPort,
  validateImageRef,
  validateRunInput,
} from './agent-logic.ts'
import { canonicalRequest, signAgentRequest, verifyAgentRequest } from './agent-signing.ts'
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

// ---- Domains ----

test('domains are normalised before they are checked or stored', () => {
  assert.equal(normalizeDomain('  Shop.Example.CO.KE. '), 'shop.example.co.ke')
})

test('real domains pass', () => {
  for (const d of ['shop.example.co.ke', 'a-b.example.com', 'xn--80ak6aa92e.com', 'EXAMPLE.org']) {
    assert.equal(validateDomain(d), null, d)
  }
})

test('things that are not a bare domain name are refused', () => {
  for (const d of ['', 'localhost', 'https://shop.example.com', 'shop.example.com/path', 'shop example.com', '*.example.com', '-a.example.com', 'a..example.com', '203.0.113.7', 'user@example.com', 'x'.repeat(64) + '.com']) {
    assert.notEqual(validateDomain(d), null, `"${d}" should be refused`)
  }
})

// ---- Images, names, ports, env ----

test('docker image references', () => {
  for (const ok of ['nginx', 'nginx:alpine', 'postgres:17', 'ghcr.io/owner/app:1.2.3', 'localhost:5000/team/app', 'n8nio/n8n', 'redis@sha256:' + 'a'.repeat(64)]) {
    assert.equal(validateImageRef(ok), null, ok)
  }
  for (const bad of ['', ' ', 'NGINX', '-v /:/host', 'nginx --privileged', 'nginx:', 'a/b/', 'nginx;rm -rf', '$(id)', 'x'.repeat(300)]) {
    assert.notEqual(validateImageRef(bad), null, `"${bad}" should be refused`)
  }
})

test('container names', () => {
  assert.equal(validateContainerName('storefront'), null)
  assert.equal(validateContainerName('my_app.v2-1'), null)
  assert.notEqual(validateContainerName('-bad'), null)
  assert.notEqual(validateContainerName('has space'), null)
  assert.notEqual(validateContainerName(''), null)
})

test('host ports: valid numbers, but never the ones the server needs', () => {
  assert.equal(validateHostPort(3000), null)
  for (const reserved of [22, 80, 443, AGENT_PORT_DEFAULT]) assert.notEqual(validateHostPort(reserved), null, String(reserved))
  for (const bad of [0, -1, 65536, 1.5, '80', null, undefined]) assert.notEqual(validateHostPort(bad), null, String(bad))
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

test('a run request is checked as a whole', () => {
  assert.equal(validateRunInput({ image: 'nginx:alpine', ports: [{ host: 8080, container: 80 }], env: {} }), null)
  assert.notEqual(validateRunInput({ image: 'NGINX', ports: [], env: {} }), null)
  assert.notEqual(validateRunInput({ image: 'nginx', name: '-x', ports: [], env: {} }), null)
  assert.notEqual(validateRunInput({ image: 'nginx', ports: [{ host: 443, container: 443 }], env: {} }), null)
  assert.match(validateRunInput({ image: 'nginx', ports: [{ host: 8080, container: 80 }, { host: 8080, container: 81 }], env: {} }) ?? '', /twice/)
})

// ---- Firewall ----

test('firewall sources: anywhere, an IPv4, or an IPv4 range', () => {
  for (const ok of ['anywhere', '203.0.113.7', '41.80.0.0/16', '10.0.0.0/8', '1.2.3.4/32']) assert.equal(validateFirewallSource(ok), null, ok)
  for (const bad of ['', 'everyone', '999.1.1.1', '1.2.3', '1.2.3.4/33', '1.2.3.4/', '1.2.3.4/8/8', '::1', '1.2.3.4 ']) assert.notEqual(validateFirewallSource(bad), null, `"${bad}"`)
})

test('a firewall rule is cleaned: 0.0.0.0/0 means anywhere, and the agent port is off limits', () => {
  assert.deepEqual(checkFirewallRule({ port: 5432, protocol: 'tcp', source: ' 0.0.0.0/0 ' }), { rule: { port: 5432, protocol: 'tcp', source: 'anywhere' }, error: null })
  assert.deepEqual(checkFirewallRule({ port: 53, protocol: 'udp', source: '41.80.0.0/16' }).rule, { port: 53, protocol: 'udp', source: '41.80.0.0/16' })
  assert.notEqual(checkFirewallRule({ port: AGENT_PORT_DEFAULT, protocol: 'tcp', source: 'anywhere' }).error, null)
  assert.notEqual(checkFirewallRule({ port: 80, protocol: 'icmp', source: 'anywhere' }).error, null)
  assert.notEqual(checkFirewallRule({ port: '80', protocol: 'tcp', source: 'anywhere' }).error, null)
  assert.notEqual(checkFirewallRule({ port: 80, protocol: 'tcp', source: 7 }).error, null)
})

// ---- Signing ----

const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const REQ = { method: 'POST', path: '/v1/containers?x=1', body: '{"image":"nginx"}' }

function signed(overrides: Partial<Parameters<typeof signAgentRequest>[1]> = {}) {
  return signAgentRequest(privateKey, { serverUuid: UUID, ...REQ, now: NOW, nonce: 'a'.repeat(32), ...overrides })
}

test('a signed request verifies on the agent side', () => {
  assert.deepEqual(verifyAgentRequest(publicKey, UUID, signed(), REQ, NOW), { ok: true })
})

test('the canonical string is stable, so other implementations can match it', () => {
  const s = canonicalRequest({ serverUuid: UUID, timestamp: 1700000000, nonce: 'n'.repeat(16), method: 'get', path: '/v1/health', body: '' })
  assert.equal(s, ['mcloud-agent-v1', UUID, '1700000000', 'n'.repeat(16), 'GET', '/v1/health', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'].join('\n'))
})

test('changing the body, path, method or server breaks the signature', () => {
  const h = signed()
  assert.equal(verifyAgentRequest(publicKey, UUID, h, { ...REQ, body: '{"image":"evil"}' }, NOW).ok, false)
  assert.equal(verifyAgentRequest(publicKey, UUID, h, { ...REQ, path: '/v1/containers?x=2' }, NOW).ok, false)
  assert.equal(verifyAgentRequest(publicKey, UUID, h, { ...REQ, method: 'DELETE' }, NOW).ok, false)
})

test('a request signed for one server is refused by another', () => {
  const other = '99999999-2222-4333-8444-555566667777'
  assert.deepEqual(verifyAgentRequest(publicKey, other, signed(), REQ, NOW), { ok: false, reason: 'wrong_server' })
  // and the header cannot be rewritten to claim the other server: the signature covers it
  assert.deepEqual(verifyAgentRequest(publicKey, other, { ...signed(), 'x-mcloud-server': other }, REQ, NOW), { ok: false, reason: 'bad_signature' })
})

test('old and future requests are refused, a small skew is fine', () => {
  const h = signed()
  assert.equal(verifyAgentRequest(publicKey, UUID, h, REQ, NOW + 30_000).ok, true)
  assert.deepEqual(verifyAgentRequest(publicKey, UUID, h, REQ, NOW + 120_000), { ok: false, reason: 'stale' })
  assert.deepEqual(verifyAgentRequest(publicKey, UUID, h, REQ, NOW - 120_000), { ok: false, reason: 'stale' })
})

test('missing or malformed headers are refused without throwing', () => {
  assert.deepEqual(verifyAgentRequest(publicKey, UUID, {}, REQ, NOW), { ok: false, reason: 'bad_headers' })
  assert.deepEqual(verifyAgentRequest(publicKey, UUID, { ...signed(), 'x-mcloud-nonce': 'short' }, REQ, NOW), { ok: false, reason: 'bad_headers' })
  assert.deepEqual(verifyAgentRequest(publicKey, UUID, { ...signed(), 'x-mcloud-timestamp': 'abc' }, REQ, NOW), { ok: false, reason: 'bad_headers' })
})

test("someone else's key cannot sign for us", () => {
  const evil = generateKeyPairSync('ed25519').privateKey
  const h = signAgentRequest(evil, { serverUuid: UUID, ...REQ, now: NOW, nonce: 'b'.repeat(32) })
  assert.deepEqual(verifyAgentRequest(publicKey, UUID, h, REQ, NOW), { ok: false, reason: 'bad_signature' })
})

test('each signed request gets a fresh nonce by default', () => {
  const a = signAgentRequest(privateKey, { serverUuid: UUID, ...REQ })
  const b = signAgentRequest(privateKey, { serverUuid: UUID, ...REQ })
  assert.notEqual(a['x-mcloud-nonce'], b['x-mcloud-nonce'])
  assert.match(a['x-mcloud-nonce'], /^[a-f0-9]{32}$/)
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
  assert.equal(items[2].href, `${BASE}/network`)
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
