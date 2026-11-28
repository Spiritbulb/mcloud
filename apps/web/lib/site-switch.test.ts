import test from 'node:test'
import assert from 'node:assert/strict'
import { otherSite, siteOrigins, siteUrl } from './site-switch'

const ORIGINS = { live: 'https://mcloud.co.ke', staging: 'https://staging.mcloud.co.ke' }

test('other site: staging points at live, production at staging', () => {
  assert.equal(otherSite({ deployEnv: 'staging' }), 'live')
  assert.equal(otherSite({ deployEnv: 'staging', vercelEnv: 'production' }), 'live')
  assert.equal(otherSite({ vercelEnv: 'production' }), 'staging')
})

test('no switch in previews or local dev', () => {
  assert.equal(otherSite({ vercelEnv: 'preview' }), null)
  assert.equal(otherSite({ vercelEnv: 'development' }), null)
  assert.equal(otherSite({}), null)
})

test('keeps path and query on the other origin', () => {
  assert.equal(siteUrl('live', '/org/spiritb/servers?x=1', ORIGINS), 'https://mcloud.co.ke/org/spiritb/servers?x=1')
  assert.equal(siteUrl('staging', '/admin', ORIGINS), 'https://staging.mcloud.co.ke/admin')
  assert.equal(siteUrl('live', '', ORIGINS), 'https://mcloud.co.ke/')
})

test('an absolute or protocol-relative path never changes the host', () => {
  assert.equal(siteUrl('live', 'https://evil.example/steal?a=1', ORIGINS), 'https://mcloud.co.ke/steal?a=1')
  assert.equal(siteUrl('live', '//evil.example/x', ORIGINS), 'https://mcloud.co.ke/x')
})

test('origins default and accept overrides', () => {
  assert.deepEqual(siteOrigins({}), ORIGINS)
  assert.deepEqual(
    siteOrigins({ live: 'http://localhost:3000/', staging: 'http://localhost:3002' }),
    { live: 'http://localhost:3000', staging: 'http://localhost:3002' },
  )
  assert.equal(siteUrl('staging', '/a', siteOrigins({ staging: 'http://localhost:3002' })), 'http://localhost:3002/a')
})
