import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { isNewerVersion, signUpdateOffer, updateOfferCanonical, verifyUpdateOffer, VERSION_CASES } from './update-offer.ts'

const UUID = '00aa11bb-2222-4333-8444-555566667777'
const RELEASE = { version: '0.3.0', url: 'https://github.com/x/releases/download/server-agent-v0.3.0/mcloud-agent-linux-x64', sha256: 'a'.repeat(64) }

test('isNewerVersion follows the shared cases', () => {
  for (const c of VERSION_CASES) assert.equal(isNewerVersion(c.a, c.b), c.newer, `${c.a} vs ${c.b}`)
})

test('an offer signed by the platform verifies, and any change breaks it', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const pem = publicKey.export({ type: 'spki', format: 'pem' }).toString()
  const offer = signUpdateOffer(privateKey, UUID, RELEASE)
  assert.deepEqual({ version: offer.version, url: offer.url, sha256: offer.sha256 }, RELEASE)
  assert.equal(verifyUpdateOffer([pem], UUID, offer), true)
  assert.equal(verifyUpdateOffer([pem], '11aa11bb-2222-4333-8444-555566667777', offer), false)
  assert.equal(verifyUpdateOffer([pem], UUID, { ...offer, url: offer.url + 'x' }), false)
  assert.equal(verifyUpdateOffer([pem], UUID, { ...offer, sha256: 'b'.repeat(64) }), false)
  const other = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }).toString()
  assert.equal(verifyUpdateOffer([other], UUID, offer), false)
  assert.equal(verifyUpdateOffer([other, pem], UUID, offer), true)
})

test('the canonical string names the protocol and every field', () => {
  assert.equal(updateOfferCanonical(UUID, RELEASE), ['mcloud-agent-update-v1', UUID, RELEASE.version, RELEASE.url, RELEASE.sha256].join('\n'))
})
