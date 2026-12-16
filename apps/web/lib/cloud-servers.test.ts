import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cloudServersEnabled } from './cloud-servers'

test('cloud servers are off unless the switch says on', () => {
  assert.equal(cloudServersEnabled(undefined), false)
  assert.equal(cloudServersEnabled(''), false)
  assert.equal(cloudServersEnabled('off'), false)
  assert.equal(cloudServersEnabled('true'), false)
  assert.equal(cloudServersEnabled('1'), false)
})

test('on turns them back on, whatever the case or spacing', () => {
  assert.equal(cloudServersEnabled('on'), true)
  assert.equal(cloudServersEnabled(' ON '), true)
})
