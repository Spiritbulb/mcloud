import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { installScript, reinstallCommand } from './install-script.ts'
import { AGENT_PREFLIGHT_SCRIPT, AGENT_RELEASE, AGENT_SERVICE_UNIT } from './agent-cloud-init.ts'

const PLATFORM = 'https://staging.mcloud.co.ke'
const TOKEN = 'A'.repeat(20) + '_-' + 'b'.repeat(21)

test('the install script is valid sh, stops on the first failure and reads the token from the environment', () => {
  const s = installScript({ platformUrl: PLATFORM, release: AGENT_RELEASE })
  assert.equal(spawnSync('sh', ['-n'], { input: s }).status, 0, 'sh -n')
  assert.ok(s.startsWith('#!/bin/sh\n'))
  assert.match(s, /^set -eu$/m)
  assert.match(s, /MCLOUD_ENROL_TOKEN/)
  assert.ok(s.includes(AGENT_RELEASE.url) && s.includes(AGENT_RELEASE.sha256))
  assert.match(s, /sha256sum -c -/)
  assert.ok(s.includes(AGENT_SERVICE_UNIT), 'installs the same unit as cloud-init')
  assert.ok(s.includes(AGENT_PREFLIGHT_SCRIPT), 'installs the rollback script')
  assert.match(s, /chmod 0755 \/usr\/local\/lib\/mcloud\/agent-preflight\.sh/)
  assert.match(s, /rm -rf \/var\/lib\/mcloud\/agent\/\*/, 'wipes the old state so the agent enrols again')
  assert.ok(s.indexOf('sha256sum -c') < s.indexOf('install -m 0755'), 'checks the hash before installing')
})

test('the install script refuses an unsafe release or platform URL', () => {
  assert.throws(() => installScript({ platformUrl: PLATFORM, release: { ...AGENT_RELEASE, sha256: 'nope' } }))
  assert.throws(() => installScript({ platformUrl: PLATFORM, release: { ...AGENT_RELEASE, url: 'https://x/$(id)' } }))
  assert.throws(() => installScript({ platformUrl: 'http://plain.example', release: AGENT_RELEASE }))
  assert.throws(() => installScript({ platformUrl: "https://x.example/'; rm -rf /", release: AGENT_RELEASE }))
})

test('the script never contains a token', () => {
  assert.ok(!/[A-Za-z0-9_-]{43}/.test(installScript({ platformUrl: PLATFORM, release: AGENT_RELEASE }).replace(AGENT_RELEASE.sha256, '')))
})

test('reinstallCommand pipes the platform script to sh as root with the token', () => {
  assert.equal(reinstallCommand(PLATFORM, TOKEN), `curl -fsSL ${PLATFORM}/api/agent/install | MCLOUD_ENROL_TOKEN=${TOKEN} sh`)
  assert.throws(() => reinstallCommand(PLATFORM, 'short'))
  assert.throws(() => reinstallCommand(PLATFORM, TOKEN.slice(0, 42) + ';'))
  assert.throws(() => reinstallCommand('http://x.example', TOKEN))
})

test('run without a valid token, the script stops before touching anything', () => {
  const s = installScript({ platformUrl: PLATFORM, release: AGENT_RELEASE })
  for (const env of [{}, { MCLOUD_ENROL_TOKEN: 'short' }, { MCLOUD_ENROL_TOKEN: 'x'.repeat(42) + ';' }]) {
    const r = spawnSync('sh', [], { input: s, env: { PATH: '/usr/bin:/bin', ...env }, encoding: 'utf8' })
    assert.equal(r.status, 1, JSON.stringify(env))
    assert.match(r.stderr, /token/i)
  }
})

// Finding 4: a failed download or hash check must leave the running agent alone, and a cut-off
// download of the script must run nothing.
test('the script downloads and verifies before it stops or wipes anything, and runs only when complete', () => {
  const s = installScript({ platformUrl: PLATFORM, release: AGENT_RELEASE })
  const at = (needle: string) => s.indexOf(needle)
  assert.ok(at('sha256sum -c') > 0)
  assert.ok(at('sha256sum -c') < at('systemctl stop mcloud-agent'), 'verify before stopping the agent')
  assert.ok(at('sha256sum -c') < at('rm -rf /var/lib/mcloud/agent/*'), 'verify before wiping its state')
  assert.match(s, /^main\(\) \{$/m)
  assert.ok(s.trimEnd().endsWith('main "$@"'), 'the last line runs everything')
})
