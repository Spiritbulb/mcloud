import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { filesImportingBrowserDb } from '../../scripts/browser-db-guard.mjs'

// Web reads and writes tables only on the server, and signs people in with WorkOS, not Supabase Auth.
test('nothing in web imports a browser Supabase client', () => {
  assert.deepEqual(filesImportingBrowserDb(path.resolve(import.meta.dirname)), [])
})
