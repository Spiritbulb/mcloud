import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildVectors } from './vectors.ts'
import { canonicalRequest, verifyAgentRequest } from './signing.ts'

const read = (name: string) => JSON.parse(readFileSync(new URL(`../vectors/${name}`, import.meta.url), 'utf8'))
const HINT = 'the committed vectors are stale: run npm run gen:vectors -w @mcloud/agent-protocol'

test('the committed vector files match the generator', () => {
  const v = buildVectors()
  assert.deepEqual(read('signing.json'), v.signing, HINT)
  assert.deepEqual(read('validation.json'), v.validation, HINT)
  assert.deepEqual(read('heartbeat.json'), v.heartbeat, HINT)
  assert.deepEqual(read('relay.json'), v.relay, HINT)
  assert.deepEqual(read('update.json'), v.update, HINT)
})

test('every signing vector verifies the way it says', () => {
  const { signing } = buildVectors()
  assert.ok(signing.cases.length >= 14)
  for (const c of signing.cases) {
    const r = verifyAgentRequest(signing.publicKeyPem, c.expectedServerUuid, c.headers, c, c.now)
    assert.equal(r.ok, c.ok, c.name)
    if (!r.ok) assert.equal(r.reason, c.reason, c.name)
    if (c.canonical !== null) {
      assert.equal(
        canonicalRequest({
          serverUuid: c.headers['x-mcloud-server'],
          timestamp: Number(c.headers['x-mcloud-timestamp']),
          nonce: c.headers['x-mcloud-nonce'],
          method: c.method,
          path: c.path,
          body: c.body,
        }),
        c.canonical,
        c.name,
      )
    }
  }
})

test('validation vectors cover the reserved ports and the duplicate-port rule', () => {
  const { validation } = buildVectors()
  const host = new Map(validation.hostPort.map((c) => [JSON.stringify(c.input), c.error]))
  assert.equal(host.get('22'), 'Port 22 is used by the server itself. Pick another one.')
  assert.equal(host.get('7443'), 'Port 7443 is used by the server itself. Pick another one.')
  assert.equal(host.get('65535'), null)
  assert.ok(validation.runInput.some((c) => c.error === 'Port 8080 is used twice.'))
  assert.ok(validation.envName.some((c) => c.input === '1A' && c.valid === false))
})
