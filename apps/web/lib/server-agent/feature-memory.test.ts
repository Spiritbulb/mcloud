import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FEATURE_MEMORY_MS, rememberHealth, rememberedFeature } from './feature-memory.ts'

const T = Date.parse('2026-12-15T21:00:00Z')

test('a reported feature is remembered for a minute, then asked again', () => {
  rememberHealth('a', { features: ['stats', 'containers'] }, T)
  assert.equal(rememberedFeature('a', 'containers', T + 1_000), true)
  assert.equal(rememberedFeature('a', 'containers', T + FEATURE_MEMORY_MS - 1), true)
  assert.equal(rememberedFeature('a', 'containers', T + FEATURE_MEMORY_MS), false)
  assert.equal(rememberedFeature('a', 'containers', T + 1_000), false, 'expired memory is dropped')
})

test('a feature the agent did not report is never taken from memory', () => {
  rememberHealth('b', { features: ['stats'] }, T)
  assert.equal(rememberedFeature('b', 'domains', T), false)
})

test('an older agent without a feature list does everything', () => {
  rememberHealth('c', {}, T)
  assert.equal(rememberedFeature('c', 'firewall', T), true)
})

test('a failed health check forgets the server', () => {
  rememberHealth('d', { features: ['containers'] }, T)
  rememberHealth('d', null, T + 1)
  assert.equal(rememberedFeature('d', 'containers', T + 2), false)
})

test('servers are kept apart, and an unknown one is asked', () => {
  rememberHealth('e', { features: ['containers'] }, T)
  assert.equal(rememberedFeature('f', 'containers', T), false)
})

test('a clock that went back is not trusted', () => {
  rememberHealth('g', { features: ['containers'] }, T)
  assert.equal(rememberedFeature('g', 'containers', T - 1), false)
})
