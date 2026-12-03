// Which commits count for the server agent's release and for the platform's (scripts/release/). The agent's
// semantic-release counts only commits touching the agent; the platform's ignores commits touching only it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AGENT_PATHS, keepCommit } from '../../../scripts/release/scoped-commits-logic.mjs'

const agent = { include: AGENT_PATHS }
const platform = { exclude: AGENT_PATHS }

test('an agent-only commit counts for the agent, not the platform', () => {
  const files = ['tools/server-agent/internal/relay/client.go', 'packages/agent-protocol/src/relay.ts']
  assert.equal(keepCommit(files, agent), true)
  assert.equal(keepCommit(files, platform), false)
})

test('a platform-only commit counts for the platform, not the agent', () => {
  const files = ['apps/web/lib/server-agent/agent-transport.ts', 'docs/server-agent.md']
  assert.equal(keepCommit(files, agent), false)
  assert.equal(keepCommit(files, platform), true)
})

test('a commit touching both counts for both', () => {
  const files = ['tools/server-agent/cmd/mcloud-agent/main.go', 'apps/web/lib/server-agent/agent-api.ts']
  assert.equal(keepCommit(files, agent), true)
  assert.equal(keepCommit(files, platform), true)
})

test('a commit with no files counts for the platform only', () => {
  assert.equal(keepCommit([], agent), false)
  assert.equal(keepCommit([], platform), true)
})

test('prefixes match whole directories, not lookalikes', () => {
  assert.equal(keepCommit(['tools/server-agent-old/x.go'], agent), false)
  assert.equal(keepCommit(['packages/agent-protocol-v2/x.ts'], platform), true)
})

test('no scope keeps everything', () => {
  assert.equal(keepCommit(['anything'], {}), true)
  assert.equal(keepCommit([]), true)
})
