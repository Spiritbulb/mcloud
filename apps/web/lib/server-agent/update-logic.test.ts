import { test } from 'node:test'
import assert from 'node:assert/strict'
import { updateToOffer, canUpdateFromPanel } from './update-logic.ts'

const PIN = { version: '0.3.0', url: 'https://x/a', sha256: 'a'.repeat(64) }

test('offer the pinned release only to an older agent that can update itself', () => {
  assert.deepEqual(updateToOffer({ version: '0.2.0', features: ['stats', 'update'] }, PIN), PIN)
  assert.equal(updateToOffer({ version: '0.3.0', features: ['update'] }, PIN), null)
  assert.equal(updateToOffer({ version: '0.4.0', features: ['update'] }, PIN), null)
  assert.equal(updateToOffer({ version: '0.2.0', features: ['stats'] }, PIN), null)
  assert.equal(updateToOffer({ version: '0.2.0' }, PIN), null)
  assert.equal(updateToOffer({ version: '0.2.0', features: ['update'] }, { ...PIN, sha256: '' }), null, 'install switched off')
})

test('the panel button needs the feature, an older version and a manager', () => {
  const h = { version: '0.2.0', features: ['update' as const] }
  assert.equal(canUpdateFromPanel(h, PIN, true), true)
  assert.equal(canUpdateFromPanel(h, PIN, false), false)
  assert.equal(canUpdateFromPanel({ ...h, version: '0.3.0' }, PIN, true), false)
  assert.equal(canUpdateFromPanel({ version: '0.2.0', features: [] }, PIN, true), false)
  assert.equal(canUpdateFromPanel(null, PIN, true), false)
})
