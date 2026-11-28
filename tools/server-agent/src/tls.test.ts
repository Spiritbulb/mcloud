import test from 'node:test'
import assert from 'node:assert/strict'
import { X509Certificate } from 'node:crypto'
import { existsSync, mkdtempSync, statSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ensureCertificate } from './tls'
import { EX_CONFIG, exitCodeFor } from './state'

test('creates a 10 year certificate and reuses it on the next call', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'agent-tls-'))
  const first = await ensureCertificate(dir)
  const cert = new X509Certificate(first.certPem)
  const daysLeft = (new Date(cert.validTo).getTime() - Date.now()) / 86_400_000
  assert.ok(daysLeft >= 3649, `days left: ${daysLeft}`)
  assert.equal(statSync(path.join(dir, 'tls.key')).mode & 0o777, 0o600)
  const second = await ensureCertificate(dir)
  assert.equal(second.certPem, first.certPem)
  assert.equal(second.keyPem, first.keyPem)
})

test('a missing openssl is a clear error', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'agent-tls-'))
  const saved = process.env.PATH
  process.env.PATH = dir
  try {
    await assert.rejects(ensureCertificate(path.join(dir, 'x')), /openssl is not installed/)
  } finally {
    process.env.PATH = saved
  }
})

test('refuses to create a certificate after enrolment', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'agent-tls-'))
  await assert.rejects(ensureCertificate(dir, { enrolled: true }), (e: unknown) => {
    assert.match((e as Error).message, /certificate missing after enrolment/)
    assert.equal(exitCodeFor(e), EX_CONFIG)
    return true
  })
  assert.ok(!existsSync(path.join(dir, 'tls.crt')))
})
