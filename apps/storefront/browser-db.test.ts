import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { filesImportingBrowserDb } from '../../scripts/browser-db-guard.mjs'

// Merchant data goes through server actions (lib/admin/*) and the shopper's session lives behind
// /api/store/[slug]/auth/*, so no browser
// Supabase client remains; none may be added.
test('browser Supabase clients are not used anywhere', () => {
  assert.deepEqual(filesImportingBrowserDb(path.resolve(import.meta.dirname)), [])
})
