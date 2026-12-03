// Guards the server page's actions: each exported action must go through runServerAction (directly,
// or through runPanelAction for the agent), which checks the session, the org membership, the
// server's ownership and (for changes) owner/admin. A new action that skips it fails here.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const FILE = 'app/(merchant)/org/[orgSlug]/servers/[uuid]/actions.ts'
const src = readFileSync(FILE, 'utf8')

test('the actions file is a server-actions module', () => {
  assert.match(src.split('\n').find((l) => l.trim() && !l.trim().startsWith('//')) ?? '', /^'use server'/)
})

test('every exported action runs inside runServerAction or runPanelAction', () => {
  const parts = src.split(/^export async function /m).slice(1)
  assert.ok(parts.length >= 8, 'expected the panel actions to be here')
  for (const part of parts) {
    const name = part.slice(0, part.indexOf('('))
    assert.match(part.split(/^}\s*$/m)[0], /run(Server|Panel)Action\(/, `${name} must call runServerAction or runPanelAction`)
  }
})

test('only async functions are exported (a server-actions file may export nothing else at runtime)', () => {
  const exportedValues = src.split('\n').filter((l) => /^export (?!async function|type |interface )/.test(l))
  assert.deepEqual(exportedValues, [])
})

test('runServerAction itself checks session, membership and the manage level', () => {
  const body = src.slice(src.indexOf('async function runServerAction'), src.indexOf('async function runPanelAction'))
  assert.match(body, /getSession\(\)/)
  assert.match(body, /loadPanelContext\(/)
  assert.match(body, /canManage/)
})

test('runPanelAction goes through runServerAction', () => {
  const body = src.slice(src.indexOf('async function runPanelAction'))
  assert.match(body.split(/^}\s*$/m)[0], /runServerAction\(/)
})

test('power actions accept only start, stop and restart', () => {
  assert.match(src, /POWER_ACTIONS = \['start', 'stop', 'restart'\]/)
  assert.match(src, /POWER_ACTIONS\.includes\(/)
})

test('agent calls are never made with an unvalidated name or id', () => {
  // Names and ids go to the agent inside URL paths; each must be checked by a validator first.
  for (const call of ['containerAction(', 'containerLogs(', 'installApp(', 'checkDomain(', 'removeDomain(', 'removeFirewallRule(']) {
    assert.ok(src.includes(`api.${call}`), `expected api.${call}`)
  }
  assert.match(src, /validateContainerName\(/)
  assert.match(src, /validateDomain\(/)
  assert.match(src, /SAFE_ID/)
})

function body(name: string): string {
  const start = src.indexOf(`export async function ${name}(`)
  assert.ok(start >= 0, `expected ${name}`)
  return src.slice(start).split(/^}\s*$/m)[0]
}

test('own servers never reach UpCloud from an action (their uuid is not UpCloud\'s)', () => {
  assert.match(body('powerAction'), /if \(await isOwnServer\(uuid\)\) throw/)
  assert.match(body('deleteServerAction'), /isOwnServer\(uuid\)\)\) throw new ShownError\('Remove it from Settings instead\.'\)/)
  const panel = src.slice(src.indexOf('async function runPanelAction')).split(/^}\s*$/m)[0]
  assert.match(panel, /if \(!\(await isOwnServer\(uuid\)\)\) \{\s*const server = await getServerDetail\(uuid\)/)
})

test('Remove from mcloud is for own servers only, needs a manager and the typed name, and never calls UpCloud', () => {
  const remove = body('removeOwnServerAction')
  assert.match(remove, /runServerAction\(orgSlug, uuid, 'manage'/)
  assert.match(remove, /row\.kind !== 'own'\) throw/)
  assert.match(remove, /confirmTitle\)\.trim\(\) !== row\.title/)
  assert.doesNotMatch(remove, /deleteServerNow|getServerDetail|startServer|stopServer|restartServer/)
})

test('Add your own server gates on session, platform admin and org membership, in that order, before anything is written', () => {
  const add = readFileSync('app/(merchant)/org/[orgSlug]/(org)/servers/own/actions.ts', 'utf8')
  assert.match(add.split('\n').find((l) => l.trim() && !l.trim().startsWith('//')) ?? '', /^'use server'/)
  const fn = add.slice(add.indexOf('export async function addOwnServerAction(')).split(/^}\s*$/m)[0]
  const at = (re: RegExp) => fn.search(re)
  const order = [/getSession\(\)/, /isPlatformAdmin\(userId\)/, /getOrgRole\(/, /ownServerTitleError\(/, /createOwnServerRow\(/, /issueEnrolment\(/, /recordAudit\(/]
  const positions = order.map(at)
  assert.ok(positions.every((p) => p >= 0), 'every step must be present')
  assert.deepEqual([...positions].sort((a, b) => a - b), positions, 'steps must run in order')
  assert.match(fn, /action: 'server\.own\.add'/)
  assert.match(fn, /backend: serverBackend\(\)/)
  const audit = fn.slice(fn.indexOf('recordAudit('), fn.indexOf('revalidatePath('))
  assert.doesNotMatch(audit, /token|command/)
  const page = readFileSync('app/(merchant)/org/[orgSlug]/(org)/servers/own/page.tsx', 'utf8')
  assert.match(page, /isPlatformAdmin\(session\.user\.id\)\)\) notFound\(\)/)
  assert.match(page, /getOrgRole\(/)
})

console.log('server actions guard: passed')

test('Remove from mcloud tells the relay after the row is deleted, best effort', () => {
  const body = src.slice(src.indexOf('export async function removeOwnServerAction')).split(/^}\s*$/m)[0]
  const removed = body.indexOf('removeOwnServerRow(')
  const told = body.indexOf('disconnectAgent(')
  assert.ok(removed > 0 && told > removed, 'disconnectAgent runs after removeOwnServerRow')
})
