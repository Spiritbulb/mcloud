// Review finding 7: minting a reinstall token voids the server's earlier unused tokens, so an old
// command (shared screen, shell history) cannot replace the pinned certificate later.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const actions = readFileSync(path.join(import.meta.dirname, '../../app/(merchant)/org/[orgSlug]/(org)/servers/[uuid]/actions.ts'), 'utf8')

test('reinstallAgentAction expires the unused tokens before it mints a new one', () => {
  const body = actions.slice(actions.indexOf('export async function reinstallAgentAction'))
  const fn = body.slice(0, body.indexOf('\n}\n'))
  const expire = fn.indexOf('expireUnusedEnrolments(row.id)')
  const create = fn.indexOf('createEnrolment(row.id')
  assert.ok(expire > 0, 'calls expireUnusedEnrolments')
  assert.ok(expire < create, 'before createEnrolment')
})
