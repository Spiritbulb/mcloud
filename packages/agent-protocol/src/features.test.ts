import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hasFeature } from './features.ts'
import type { AgentFeature } from './types.ts'

test('a health reply without features has every feature', () => {
  assert.equal(hasFeature({}, 'domains'), true)
  assert.equal(hasFeature(null, 'stats'), false)
  assert.equal(hasFeature(undefined, 'stats'), false)
})

test('a listed feature set is exact', () => {
  const h = { features: ['stats', 'containers'] as AgentFeature[] }
  assert.equal(hasFeature(h, 'containers'), true)
  assert.equal(hasFeature(h, 'firewall'), false)
})
