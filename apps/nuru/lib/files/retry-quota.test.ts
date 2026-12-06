// "Try again" starts a full generation (~150k tokens), so retries are capped per person per rolling
// 24 hours, counted under the same advisory lock as uploads and asks (2026-12-04 review).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { RETRY_LIMIT_PER_DAY } from './upload-logic'

const read = (p: string) => readFileSync(path.join(import.meta.dirname, p), 'utf8')

test('the daily retry limit is 10', () => {
  assert.equal(RETRY_LIMIT_PER_DAY, 10)
})

test('the retry claim is counted and logged under the per-user advisory lock', () => {
  const src = read('queries.ts')
  const fn = src.slice(src.indexOf('export async function claimForRetry'), src.indexOf('export async function savePages'))
  assert.match(fn, /pg_advisory_xact_lock\(hashtext\(\$\{ownerId\}\)\)/)
  assert.match(fn, /count\(\*\)[^`]*from file_retries where owner_id = \$\{ownerId\} and created_at > now\(\) - interval '24 hours'/)
  assert.match(fn, /insert into file_retries/)
})

test('the retry route passes the limit and answers 429 when it is reached', () => {
  const src = read('../../app/api/files/[id]/retry/route.ts')
  assert.match(src, /claimForRetry\(user\.id, file\.id, RETRY_LIMIT_PER_DAY\)/)
  assert.match(src, /status: 429/)
})
