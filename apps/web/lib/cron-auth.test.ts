import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bearerMatches } from './cron-auth.ts'

test('only the exact bearer token passes, and an unset secret refuses everything', () => {
  assert.equal(bearerMatches('Bearer s3cret', 's3cret'), true)
  assert.equal(bearerMatches('Bearer s3cret ', 's3cret'), false)
  assert.equal(bearerMatches('s3cret', 's3cret'), false)
  assert.equal(bearerMatches(null, 's3cret'), false)
  assert.equal(bearerMatches('Bearer ', ''), false)
  assert.equal(bearerMatches('Bearer undefined', undefined), false)
})
