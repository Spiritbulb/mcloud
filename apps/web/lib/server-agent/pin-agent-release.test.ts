// The release workflow pins each agent release by rewriting AGENT_RELEASE (scripts/release/pin-agent-release.mjs).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { pinAgentRelease, releaseUrl } from '../../../../scripts/release/pin-agent-release.mjs'

const source = readFileSync(new URL('./agent-cloud-init.ts', import.meta.url), 'utf8')
const SHA = 'a'.repeat(64)

test('rewrites version, url and sha256 of the real pin, and nothing else', () => {
  const out = pinAgentRelease(source, { version: '0.5.0-rc.1', sha256: SHA })
  assert.match(out, /version: '0\.5\.0-rc\.1',/)
  assert.ok(out.includes(`url: '${releaseUrl('0.5.0-rc.1')}',`))
  assert.match(out, new RegExp(`sha256: '${SHA}',`))
  const strip = (s: string) => s.replace(/export const AGENT_RELEASE[^=]*=\s*\{[^}]*\}/, '')
  assert.equal(strip(out), strip(source))
})

test('the url names the release tag', () => {
  assert.equal(releaseUrl('0.5.0'), 'https://github.com/Spiritbulb/mcloud/releases/download/server-agent-v0.5.0/mcloud-agent-linux-x64')
})

test('pinning twice is stable', () => {
  const once = pinAgentRelease(source, { version: '0.5.0', sha256: SHA })
  assert.equal(pinAgentRelease(once, { version: '0.5.0', sha256: SHA }), once)
})

test('refuses a bad version or hash', () => {
  assert.throws(() => pinAgentRelease(source, { version: 'v0.5.0', sha256: SHA }))
  assert.throws(() => pinAgentRelease(source, { version: '0.5.0', sha256: 'ABC' }))
  assert.throws(() => pinAgentRelease(source, { version: "0.5.0'; evil", sha256: SHA }))
})

test('refuses a file without exactly one AGENT_RELEASE block', () => {
  assert.throws(() => pinAgentRelease('const x = 1', { version: '0.5.0', sha256: SHA }))
})
