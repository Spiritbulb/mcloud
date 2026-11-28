import test from 'node:test'
import assert from 'node:assert/strict'
import { UPCLOUD_DEFAULT_BASE, isReverbUpcloud, reverbOrgAllowed, upcloudBase } from './reverb-mode'

const REVERB = 'http://reverb:8731/1.3'

test('unset base uses real UpCloud and is not reverb', () => {
  assert.equal(upcloudBase({ nodeEnv: 'production' }), UPCLOUD_DEFAULT_BASE)
  assert.equal(isReverbUpcloud({ nodeEnv: 'production' }), false)
  assert.equal(isReverbUpcloud({ base: '', nodeEnv: 'production' }), false)
})

test('base equal to the default is not reverb', () => {
  assert.equal(isReverbUpcloud({ base: UPCLOUD_DEFAULT_BASE, nodeEnv: 'production' }), false)
  assert.equal(isReverbUpcloud({ base: `${UPCLOUD_DEFAULT_BASE}/`, nodeEnv: 'production' }), false)
})

test('reverb under next dev', () => {
  const env = { base: REVERB, nodeEnv: 'development' }
  assert.equal(upcloudBase(env), REVERB)
  assert.equal(isReverbUpcloud(env), true)
})

test('reverb on staging', () => {
  const env = { base: REVERB, nodeEnv: 'production', deployEnv: 'staging' }
  assert.equal(upcloudBase(env), REVERB)
  assert.equal(isReverbUpcloud(env), true)
})

test('throws in production build', () => {
  const env = { base: REVERB, nodeEnv: 'production' }
  assert.throws(() => upcloudBase(env), /only allowed in next dev or on staging/)
  assert.throws(() => isReverbUpcloud(env), /only allowed in next dev or on staging/)
  assert.throws(() => upcloudBase({ base: REVERB, nodeEnv: 'production', deployEnv: 'preview' }))
})

test('trailing slash on the base is removed', () => {
  assert.equal(upcloudBase({ base: `${REVERB}/`, nodeEnv: 'development' }), REVERB)
})

test('org allowlist', () => {
  assert.equal(reverbOrgAllowed('spiritb', {}), true)
  assert.equal(reverbOrgAllowed('acme', {}), false)
  assert.equal(reverbOrgAllowed('acme', { orgs: ' spiritb , acme ' }), true)
  assert.equal(reverbOrgAllowed('spiritb', { orgs: ' spiritb , acme ' }), true)
  assert.equal(reverbOrgAllowed('', { orgs: 'spiritb,,' }), false)
})
