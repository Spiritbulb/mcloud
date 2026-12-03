// Review finding 7: minting a reinstall token voids the server's earlier unused tokens, so an old
// command (shared screen, shell history) cannot replace the pinned certificate later.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const actions = readFileSync(path.join(import.meta.dirname, '../../app/(merchant)/org/[orgSlug]/servers/[uuid]/actions.ts'), 'utf8')

const db = readFileSync(path.join(import.meta.dirname, 'enrolment-db.ts'), 'utf8')

test('reinstallAgentAction mints through issueEnrolment, which expires the unused tokens first', () => {
  const body = actions.slice(actions.indexOf('export async function reinstallAgentAction'))
  const fn = body.slice(0, body.indexOf('\n}\n'))
  assert.match(fn, /issueEnrolment\(row\.id/)
  const issue = db.slice(db.indexOf('export async function issueEnrolment'))
  const helper = issue.slice(0, issue.indexOf('\n}\n'))
  const expire = helper.indexOf('expireUnusedEnrolments(serverId)')
  const create = helper.indexOf('createEnrolment(serverId')
  assert.ok(expire > 0, 'calls expireUnusedEnrolments')
  assert.ok(expire < create, 'before createEnrolment')
})
