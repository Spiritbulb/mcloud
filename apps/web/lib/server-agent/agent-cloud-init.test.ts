import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import {
  AGENT_PREFLIGHT_SCRIPT,
  AGENT_RELEASE,
  AGENT_SERVICE_UNIT,
  agentInstallConfig,
  agentUserData,
  isAgentTemplate,
  isPreparedTemplate,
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
  assert.equal(agentInstallConfig(env, { ...release, sha256: 'A'.repeat(64) }), null)
  assert.equal(agentInstallConfig(env, { ...release, url: 'https://x.example/$(id)' }), null)
})

test('the shipped release is consistent: sha256 empty or 64 lowercase hex, url names its version', () => {
  assert.ok(AGENT_RELEASE.sha256 === '' || /^[0-9a-f]{64}$/.test(AGENT_RELEASE.sha256), AGENT_RELEASE.sha256)
  assert.equal(
    AGENT_RELEASE.url,
    `https://github.com/Spiritbulb/mcloud/releases/download/server-agent-v${AGENT_RELEASE.version}/mcloud-agent-linux-x64`,
  )
})

test('agentUserData refuses a release that is not safe to put in the script', () => {
  const make = (r: typeof release) => () => agentUserData({ platformUrl: 'https://mcloud.example', token: 't', release: r })
  for (const sha256 of ['', 'abc', 'A'.repeat(64), 'g'.repeat(64), `${SHA}0`, `${SHA.slice(1)}"`]) {
    assert.throws(make({ ...release, sha256 }), /sha256/, sha256)
  }
  for (const url of [
    'http://github.com/x',
    'ftp://github.com/x',
    'https://github.com/x`id`',
    'https://github.com/$(id)',
    'https://github.com/x"y',
    'https://github.com/x y',
    'https://github.com/x\ny',
    'https://github.com/x<y>',
    'https://',
  ]) {
    assert.throws(make({ ...release, url }), /url/, url)
  }
  assert.doesNotThrow(make({ ...release, url: "https://example.com/a-b_c.d~e/f?x=1&y=(2)!*+,;=%20#frag@'" }))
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
  // Nothing outside that one entry may touch the binary or the service. (The preflight script's
  // file contents mention sha256sum too, so count in the commands cloud-init runs.)
  assert.equal(ud.split('runcmd:\n')[1].split('sha256sum').length - 1, 1)
  assert.equal(ud.split('systemctl enable').length - 1, 1)
})

test('a token with quotes and newlines cannot break out of its scalar', () => {
  const token = 'x"\n  - path: "/etc/evil"\n#\\'
  const ud = agentUserData({ platformUrl: 'https://mcloud.example', token, release })
  assert.equal(ud.split('\n').length, 15)
  assert.equal(ud.split('\n').filter((l) => l.startsWith('  - path:')).length, 3)
  assert.ok(!ud.includes('/etc/evil"\n'))
  assert.equal(JSON.parse(contents(ud)[0]).enrolToken, token)
})

test('the embedded unit is byte-identical to the agent package unit', () => {
  const file = path.join(import.meta.dirname, '../../../../tools/server-agent/mcloud-agent.service')
  assert.equal(AGENT_SERVICE_UNIT, readFileSync(file, 'utf8'))
})

test('the embedded preflight script is byte-identical to the agent package script and is installed executable', () => {
  const file = path.join(import.meta.dirname, '../../../../tools/server-agent/agent-preflight.sh')
  assert.equal(AGENT_PREFLIGHT_SCRIPT, readFileSync(file, 'utf8'))
  assert.match(AGENT_SERVICE_UNIT, /^ExecStartPre=-\/usr\/local\/lib\/mcloud\/agent-preflight\.sh$/m)
  const ud = agentUserData({ platformUrl: 'https://mcloud.example', token: 'A'.repeat(43), release: AGENT_RELEASE })
  assert.match(ud, /path: "\/usr\/local\/lib\/mcloud\/agent-preflight\.sh"\n    permissions: '0755'/)
})

test('isAgentTemplate accepts Ubuntu and Debian only', () => {
  assert.equal(isAgentTemplate('Ubuntu Server 24.04 LTS (Noble Numbat)'), true)
  assert.equal(isAgentTemplate('Debian 12 (Bookworm)'), true)
  assert.equal(isAgentTemplate('Rocky Linux 9'), false)
})

test('a prepared template only writes the config and starts the agent', () => {
  const token = 'A'.repeat(43)
  const ud = agentUserData({ platformUrl: 'https://mcloud.example', token, release: AGENT_RELEASE, prepared: true })
  assert.ok(!ud.includes('packages:'), 'no apt install')
  assert.ok(!ud.includes('curl'), 'no download')
  assert.ok(!ud.includes(AGENT_RELEASE.url))
  assert.ok(ud.includes('/var/lib/mcloud/agent/config.json'))
  assert.match(ud, /systemctl enable --now mcloud-agent/)
  assert.equal(JSON.parse(contents(ud)[0]).enrolToken, token)
})

test('isPreparedTemplate reads SERVER_AGENT_PREPARED_TEMPLATES', () => {
  const uuid = 'e1d5b0a4-7c62-4f39-8a1e-5b9c3d7f2a04'
  assert.equal(isPreparedTemplate(uuid, { SERVER_AGENT_PREPARED_TEMPLATES: ` ${uuid} , other ` }), true)
  assert.equal(isPreparedTemplate(uuid, { SERVER_AGENT_PREPARED_TEMPLATES: 'other' }), false)
  assert.equal(isPreparedTemplate(uuid, {}), false)
})

test('cloud-init opens no port 7443: the agent dials out and listens on nothing', () => {
  for (const prepared of [false, true]) {
    const ud = agentUserData({ platformUrl: 'https://mcloud.example', token: 'A'.repeat(43), release: AGENT_RELEASE, prepared })
    assert.ok(!ud.includes('7443'), `user data (prepared=${prepared})`)
    assert.doesNotMatch(ud, /ufw|iptables|firewall-cmd|nft /)
  }
  assert.ok(!AGENT_SERVICE_UNIT.includes('7443'))
})
