import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// The mobile upload writes with the service-role client and overwrites, so the path must be parsed as
// `<storeId>/…` and the caller must manage that store; a session alone once let anyone write anywhere.
test('mobile upload checks the caller manages the store in the path', () => {
    const dir = path.dirname(fileURLToPath(import.meta.url))
    const src = readFileSync(path.join(dir, 'route.ts'), 'utf8')
    assert.match(src, /parseUploadKey\(/)
    assert.match(src, /requireStoreAccessById\(parsed\.storeId, auth\.user\.id\)/)
    assert.match(src, /!canManage\(access\.role\)/)
    assert.doesNotMatch(src, /\.from\(bucket\)/)
})
