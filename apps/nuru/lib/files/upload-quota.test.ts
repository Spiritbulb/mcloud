// Each upload can send ~150k tokens to the model. Owner's choice (2026-12-04): 20 uploads per
// person per rolling 24 hours, counted in the database under the same advisory lock as asks, so
// parallel requests cannot slip past the count (found in the 2026-12-04 review).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { UPLOAD_LIMIT_PER_DAY } from './upload-logic'

const read = (p: string) => readFileSync(path.join(import.meta.dirname, p), 'utf8')

test('the daily upload limit is 20', () => {
    assert.equal(UPLOAD_LIMIT_PER_DAY, 20)
})

test('the upload route creates the file only within the quota', () => {
    const src = read('../../app/api/files/upload-url/route.ts')
    assert.match(src, /createFileWithinQuota\(user\.id, \{[^}]*\}, UPLOAD_LIMIT_PER_DAY\)/)
    assert.doesNotMatch(src, /\bcreateFile\(/)
})

test('the quota is counted under the per-user advisory lock', () => {
    const src = read('queries.ts')
    const fn = src.slice(src.indexOf('export async function createFileWithinQuota'))
    assert.match(fn.slice(0, 900), /pg_advisory_xact_lock\(hashtext\(\$\{ownerId\}\)\)/)
    assert.match(fn.slice(0, 900), /count\(\*\) from files where owner_id = \$\{ownerId\} and created_at > now\(\) - interval '24 hours'\) < \$\{limit\}/)
})
