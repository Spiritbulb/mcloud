import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import {
  AGENT_RELEASE,
  AGENT_SERVICE_UNIT,
  agentInstallConfig,
  agentUserData,
  isAgentTemplate,
} from './agent-cloud-init.ts'

const SHA = 'a'.repeat(64)
const release = { ...AGENT_RELEASE, sha256: SHA }
const env = {
  SERVER_AGENT_INSTALL: '1',
  SERVER_AGENT_SIGNING_KEY: 'k',
  SERVER_AGENT_PLATFORM_URL: 'https://mcloud.example/some/path',
}

test('agentInstallConfig is null unless everything is on', () => {
  assert.deepEqual(agentInstallConfig(env, release), { platformUrl: 'https://mcloud.example' })
  assert.equal(agentInstallConfig({ ...env, SERVER_AGENT_INSTALL: '0' }, release), null)
  assert.equal(agentInstallConfig({ ...env, SERVER_AGENT_INSTALL: undefined }, release), null)
  assert.equal(agentInstallConfig({ ...env, SERVER_AGENT_SIGNING_KEY: '' }, release), null)
  assert.equal(agentInstallConfig({ ...env, SERVER_AGENT_PLATFORM_URL: 'http://mcloud.example' }, release), null)
  assert.equal(agentInstallConfig({ ...env, SERVER_AGENT_PLATFORM_URL: 'nonsense' }, release), null)
  assert.equal(agentInstallConfig({ ...env, SERVER_AGENT_PLATFORM_URL: undefined }, release), null)
  assert.equal(agentInstallConfig(env, { ...release, sha256: '' }), null)
  assert.equal(agentInstallConfig(env, { ...release, sha256: 'abc' }), null)
})

test('the shipped release stays unpinned until its hash is known', () => {
  assert.equal(agentInstallConfig(env), null)
})

function contents(userData: string): string[] {
  return userData
    .split('\n')
    .filter((l) => l.startsWith('    content: '))
    .map((l) => JSON.parse(l.slice('    content: '.length)) as string)
}

test('agentUserData is a cloud-config with the token only in the config file', () => {
  const token = 'TOKEN-abc_123'
  const ud = agentUserData({ platformUrl: 'https://mcloud.example', token, release })
  assert.ok(ud.startsWith('#cloud-config\n'))
  assert.equal(ud.split(token).length - 1, 1)
  const [config, unit] = contents(ud)
  assert.deepEqual(JSON.parse(config), { platformUrl: 'https://mcloud.example', enrolToken: token })
  assert.equal(unit, AGENT_SERVICE_UNIT)
  assert.match(ud, /packages: \["docker\.io", "curl"\]/)
  assert.match(ud, /permissions: '0600'/)
})

test('the install is one && chain: verify before install, service last', () => {
  const ud = agentUserData({ platformUrl: 'https://mcloud.example', token: 't', release })
  const runcmd = ud.split('runcmd:\n')[1].trim().replace(/^- /, '')
  const [sh, c, script] = JSON.parse(runcmd) as string[]
  assert.equal(sh, 'sh')
  assert.equal(c, '-c')
  const steps = script.split(' && ')
  const at = (needle: string) => steps.findIndex((s) => s.includes(needle))
  assert.ok(at('chmod 700 /var/lib/mcloud/agent') >= 0)
  assert.ok(at('curl -fsSL') < at('sha256sum -c'))
  assert.ok(at('sha256sum -c') < at('install -m 0755'))
  assert.ok(at('install -m 0755') < at('daemon-reload'))
  assert.ok(at('daemon-reload') < at('enable --now docker mcloud-agent'))
  assert.ok(steps[at('sha256sum -c')].includes(`echo "${SHA}  /tmp/mcloud-agent.download" | sha256sum -c -`))
  assert.ok(steps[at('install -m 0755')].includes('/usr/local/bin/mcloud-agent'))
  // Nothing outside that one entry may touch the binary or the service.
  assert.equal(ud.split('sha256sum').length - 1, 1)
  assert.equal(ud.split('systemctl enable').length - 1, 1)
})

test('a token with quotes and newlines cannot break out of its scalar', () => {
  const token = 'x"\n  - path: "/etc/evil"\n#\\'
  const ud = agentUserData({ platformUrl: 'https://mcloud.example', token, release })
  assert.equal(ud.split('\n').length, 12)
  assert.equal(ud.split('\n').filter((l) => l.startsWith('  - path:')).length, 2)
  assert.ok(!ud.includes('/etc/evil"\n'))
  assert.equal(JSON.parse(contents(ud)[0]).enrolToken, token)
})

test('the embedded unit is byte-identical to the agent package unit', () => {
  const file = path.join(import.meta.dirname, '../../../../tools/server-agent/mcloud-agent.service')
  assert.equal(AGENT_SERVICE_UNIT, readFileSync(file, 'utf8'))
})

test('isAgentTemplate accepts Ubuntu and Debian only', () => {
  assert.equal(isAgentTemplate('Ubuntu Server 24.04 LTS (Noble Numbat)'), true)
  assert.equal(isAgentTemplate('Debian 12 (Bookworm)'), true)
  assert.equal(isAgentTemplate('Rocky Linux 9'), false)
})
