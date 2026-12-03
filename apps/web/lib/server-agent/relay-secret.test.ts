import { test } from 'node:test'
import assert from 'node:assert/strict'
import { relayUrl, requireRelaySecret } from './relay-secret.ts'

const SECRET = 'relay-secret-value-0123456789'
const req = (secret?: string) => new Request('https://x.test/api/agent/relay/cert', { headers: secret === undefined ? {} : { 'x-relay-secret': secret } })

test('refuses when the secret is unset', () => {
  const saved = process.env.SERVER_AGENT_RELAY_SECRET
  delete process.env.SERVER_AGENT_RELAY_SECRET
  try {
    assert.equal(requireRelaySecret(req('')), false)
    assert.equal(requireRelaySecret(req('anything')), false)
  } finally {
    if (saved !== undefined) process.env.SERVER_AGENT_RELAY_SECRET = saved
  }
})

test('refuses a wrong secret of the same length', () => {
  process.env.SERVER_AGENT_RELAY_SECRET = SECRET
  assert.equal(requireRelaySecret(req('X' + SECRET.slice(1))), false)
  assert.equal(requireRelaySecret(req('short')), false)
  assert.equal(requireRelaySecret(req()), false)
})

test('accepts the right secret', () => {
  process.env.SERVER_AGENT_RELAY_SECRET = SECRET
  assert.equal(requireRelaySecret(req(SECRET)), true)
})

test('relayUrl refuses http', () => {
  assert.equal(relayUrl({ SERVER_AGENT_RELAY_URL: 'http://relay.example.com' }), null)
  assert.equal(relayUrl({ SERVER_AGENT_RELAY_URL: 'not a url' }), null)
  assert.equal(relayUrl({}), null)
  assert.equal(relayUrl({ SERVER_AGENT_RELAY_URL: 'https://relay.example.com/' }), 'https://relay.example.com')
})

test('relayUrl refuses a path, query or hash', () => {
  for (const v of ['https://relay.example.com/v1', 'https://relay.example.com/a/', 'https://relay.example.com?x=1', 'https://relay.example.com/?', 'https://relay.example.com#h', 'https://relay.example.com/#']) {
    assert.equal(relayUrl({ SERVER_AGENT_RELAY_URL: v }), null, v)
  }
  assert.equal(relayUrl({ SERVER_AGENT_RELAY_URL: 'https://relay.example.com' }), 'https://relay.example.com')
  assert.equal(relayUrl({ SERVER_AGENT_RELAY_URL: 'https://relay.example.com:8443/' }), 'https://relay.example.com:8443')
})
