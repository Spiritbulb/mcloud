import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { X509Certificate, createPublicKey, generateKeyPairSync } from 'node:crypto'
import {
  certAnswerFor,
  hashEnrolToken,
  normaliseCertificate,
  newEnrolToken,
  panelAvailability,
  readBodyLimited,
  showUnavailableNotice,
  parseEnrolRequest,
  platformPublicKeys,
} from './enrolment-logic.ts'

function makeCert(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'enrol-test-'))
  try {
    execFileSync(
      'openssl',
      ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes',
        '-keyout', path.join(dir, 'k.pem'), '-out', path.join(dir, 'c.pem'), '-days', '1', '-subj', '/CN=test'],
      { stdio: 'ignore' },
    )
    return readFileSync(path.join(dir, 'c.pem'), 'utf8')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
const CERT = makeCert()
const TOKEN = newEnrolToken()

test('token is 32 random bytes as base64url, and unique', () => {
  assert.equal(Buffer.from(TOKEN, 'base64url').length, 32)
  assert.match(TOKEN, /^[A-Za-z0-9_-]{43}$/)
  assert.notEqual(TOKEN, newEnrolToken())
})

test('hash is a stable sha256 hex', () => {
  assert.match(hashEnrolToken(TOKEN), /^[0-9a-f]{64}$/)
  assert.equal(hashEnrolToken(TOKEN), hashEnrolToken(TOKEN))
  assert.notEqual(hashEnrolToken(TOKEN), hashEnrolToken(newEnrolToken()))
})

test('parseEnrolRequest accepts a well-formed body', () => {
  assert.deepEqual(parseEnrolRequest({ token: TOKEN, certPem: CERT, version: '1.0.0' }), {
    token: TOKEN, certPem: CERT, version: '1.0.0',
  })
})

test('parseEnrolRequest rejects bad shapes', () => {
  const ok = { token: TOKEN, certPem: CERT, version: '1.0.0' }
  assert.equal(parseEnrolRequest(null), null)
  assert.equal(parseEnrolRequest('x'), null)
  assert.equal(parseEnrolRequest({ ...ok, token: undefined }), null)
  assert.equal(parseEnrolRequest({ ...ok, certPem: undefined }), null)
  assert.equal(parseEnrolRequest({ ...ok, version: undefined }), null)
  assert.equal(parseEnrolRequest({ ...ok, token: 42 }), null)
  assert.equal(parseEnrolRequest({ ...ok, certPem: 42 }), null)
  assert.equal(parseEnrolRequest({ ...ok, version: 1 }), null)
  assert.equal(parseEnrolRequest({ ...ok, token: 'short' }), null)
  assert.equal(parseEnrolRequest({ ...ok, token: TOKEN + 'A' }), null)
  assert.equal(parseEnrolRequest({ ...ok, token: '!'.repeat(43) }), null)
  assert.equal(parseEnrolRequest({ ...ok, certPem: 'a'.repeat(9 * 1024) }), null)
  assert.equal(parseEnrolRequest({ ...ok, version: 'v'.repeat(33) }), null)
  assert.equal(parseEnrolRequest({ ...ok, version: '1.0\n.0' }), null)
  assert.equal(parseEnrolRequest({ ...ok, version: '1.0\u0000' }), null)
  assert.equal(parseEnrolRequest({ ...ok, version: '1 0' }), null)
})

test('normaliseCertificate round-trips one certificate', () => {
  const out = normaliseCertificate(CERT)
  assert.ok(out)
  assert.equal(new X509Certificate(out).fingerprint256, new X509Certificate(CERT).fingerprint256)
  assert.equal(normaliseCertificate(out), out)
})

test('normaliseCertificate refuses anything but exactly one certificate', () => {
  const priv = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
  assert.equal(normaliseCertificate(CERT + CERT), null)
  assert.equal(normaliseCertificate(CERT + priv), null)
  assert.equal(normaliseCertificate(priv + CERT), null)
  assert.equal(normaliseCertificate('junk\n' + CERT + 'trailing'), null)
  assert.equal(normaliseCertificate(''), null)
  assert.equal(normaliseCertificate(priv), null)
  assert.equal(normaliseCertificate('-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n'), null)
})

test('platformPublicKeys derives the SPKI PEM and appends extras', () => {
  const { privateKey } = generateKeyPairSync('ed25519')
  const der = privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64')
  const expected = createPublicKey(privateKey).export({ type: 'spki', format: 'pem' }).toString()
  assert.deepEqual(platformPublicKeys({ SERVER_AGENT_SIGNING_KEY: der }), [expected])

  const extra1 = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }).toString()
  const extra2 = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }).toString()
  assert.deepEqual(
    platformPublicKeys({ SERVER_AGENT_SIGNING_KEY: der, SERVER_AGENT_EXTRA_PUBLIC_KEYS: `${extra1}\n\n${extra2}` }),
    [expected, extra1.trim() + '\n', extra2.trim() + '\n'],
  )
})

test('platformPublicKeys drops extra keys that are garbage or not Ed25519', () => {
  const { privateKey } = generateKeyPairSync('ed25519')
  const der = privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64')
  const good = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }).toString()
  const rsa = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).publicKey.export({ type: 'spki', format: 'pem' }).toString()
  const out = platformPublicKeys({
    SERVER_AGENT_SIGNING_KEY: der,
    SERVER_AGENT_EXTRA_PUBLIC_KEYS: `-----BEGIN PUBLIC KEY-----\ngarbage\n-----END PUBLIC KEY-----\n\n${rsa}\n\n${good}`,
  })
  assert.equal(out.length, 2)
  assert.equal(out[1], good)
})

test('platformPublicKeys is empty when no key is configured or the key is bad', () => {
  assert.deepEqual(platformPublicKeys({}), [])
  assert.deepEqual(platformPublicKeys({ SERVER_AGENT_SIGNING_KEY: 'not a key' }), [])
  const extra = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }).toString()
  assert.deepEqual(platformPublicKeys({ SERVER_AGENT_EXTRA_PUBLIC_KEYS: extra }), [])
})

test('panelAvailability', () => {
  const now = Date.parse('2026-11-28T09:00:00Z')
  const future = '2026-11-29T09:00:00Z'
  const past = '2026-11-27T09:00:00Z'
  assert.equal(panelAvailability({ enrolledAt: past, pendingUntil: null }, now), 'on')
  assert.equal(panelAvailability({ enrolledAt: past, pendingUntil: future }, now), 'on')
  assert.equal(panelAvailability({ enrolledAt: null, pendingUntil: future }, now), 'installing')
  assert.equal(panelAvailability({ enrolledAt: null, pendingUntil: past }, now), 'none')
  assert.equal(panelAvailability({ enrolledAt: null, pendingUntil: null }, now), 'none')
})

test('showUnavailableNotice: only for none, and only when the platform could have installed an agent', () => {
  assert.equal(showUnavailableNotice('none', true), true)
  assert.equal(showUnavailableNotice('none', false), false)
  assert.equal(showUnavailableNotice('installing', true), false)
  assert.equal(showUnavailableNotice('installing', false), false)
  assert.equal(showUnavailableNotice('on', true), false)
  assert.equal(showUnavailableNotice('on', false), false)
})

function streamOf(parts: string[]): ReadableStream<Uint8Array> {
  let i = 0
  return new ReadableStream<Uint8Array>({
    pull(c) {
      if (i < parts.length) c.enqueue(new TextEncoder().encode(parts[i++]))
      else c.close()
    },
  })
}

test('readBodyLimited reads a body up to the limit', async () => {
  assert.equal(await readBodyLimited(streamOf(['{"a":', '1}']), 16), '{"a":1}')
  assert.equal(await readBodyLimited(streamOf(['x'.repeat(16)]), 16), 'x'.repeat(16))
  assert.equal(await readBodyLimited(null, 16), '')
  assert.equal(await readBodyLimited(streamOf(['é']), 16), 'é')
})

test('readBodyLimited stops at the first chunk past the limit instead of buffering the rest', async () => {
  let pulls = 0
  const endless = new ReadableStream<Uint8Array>({
    pull(c) {
      pulls++
      c.enqueue(new Uint8Array(1024))
    },
  })
  assert.equal(await readBodyLimited(endless, 16 * 1024), null)
  assert.ok(pulls <= 20, `pulled ${pulls} chunks`)
  assert.equal(await readBodyLimited(streamOf(['x'.repeat(10), 'x'.repeat(10)]), 16), null)
})

// The relay's cert route (R14): `gone` stops the agent only for cloud servers.
test('certAnswerFor: no row → removed (404)', () => {
  assert.deepEqual(certAnswerFor(null), { status: 'removed' })
})

test('certAnswerFor: cloud gone → removed', () => {
  assert.deepEqual(certAnswerFor({ kind: 'cloud', lifecycle: 'gone', agent_cert_pem: 'PEM' }), { status: 'removed' })
  assert.deepEqual(certAnswerFor({ kind: 'cloud', lifecycle: 'gone', agent_cert_pem: null }), { status: 'removed' })
})

test('certAnswerFor: own gone → ok/not_enrolled per cert', () => {
  assert.deepEqual(certAnswerFor({ kind: 'own', lifecycle: 'gone', agent_cert_pem: 'PEM' }), { status: 'ok', certPem: 'PEM' })
  assert.deepEqual(certAnswerFor({ kind: 'own', lifecycle: 'gone', agent_cert_pem: null }), { status: 'not_enrolled' })
})

test('certAnswerFor: no cert → not_enrolled (409)', () => {
  assert.deepEqual(certAnswerFor({ kind: 'cloud', lifecycle: 'active', agent_cert_pem: null }), { status: 'not_enrolled' })
  assert.deepEqual(certAnswerFor({ kind: 'own', lifecycle: 'active', agent_cert_pem: null }), { status: 'not_enrolled' })
  assert.deepEqual(certAnswerFor({ kind: 'cloud', lifecycle: 'active', agent_cert_pem: 'PEM' }), { status: 'ok', certPem: 'PEM' })
})
