// The NGO stores' removal (migrations/20261207_one_vertical.sql) must use the one store-delete
// path, delete_store_cascade, which keeps the org's wallet history and checks unpaid Reach payouts.
// The live dry run is the real check; this pins what a reviewer found wrong in an earlier draft.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const sql = readFileSync(fileURLToPath(new URL('../../../migrations/20261207_one_vertical.sql', import.meta.url)), 'utf8')
const code = sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n')

assert.match(code, /delete_store_cascade\(/, 'deletes through delete_store_cascade')
assert.doesNotMatch(code, /delete\s+from\s+wallet_ledger_entries/i, 'wallet history belongs to the org and is kept')
assert.doesNotMatch(code, /where\s+customer_id\s+in/i, 'no delete keyed only on customer')
assert.equal((code.match(/delete\s+from\s+\w+/gi) ?? []).length, 0, 'no hand-written deletes: one delete path')
assert.match(code, /slug in \('spiritbulb-foundation', 'kfs'\) and type = 'ngo'/, 'only the two NGO stores')
console.log('one-vertical-migration.test.ts OK')
