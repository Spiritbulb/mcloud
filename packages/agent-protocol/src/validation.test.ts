import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  AGENT_PORT_DEFAULT,
  checkFirewallRule,
  normalizeDomain,
  validateContainerName,
  validateDomain,
  validateFirewallSource,
  validateHostPort,
  validateImageRef,
  validateRunInput,
} from './validation.ts'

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
