import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import {
  AGENT_BIN_PATH,
  AGENT_DOCKER_FILTER_PATH,
  AGENT_DOCKER_FILTER_SERVICE_UNIT,
  AGENT_DOCKER_FILTER_SOCKET_UNIT,
  AGENT_PREFLIGHT_SCRIPT,
  AGENT_RELEASE,
  AGENT_SERVICE_UNIT,
  AGENT_USER_SETUP,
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
  const [config, unit, socket, filter] = contents(ud)
  assert.deepEqual(JSON.parse(config), { platformUrl: 'https://mcloud.example', enrolToken: token })
  assert.equal(unit, AGENT_SERVICE_UNIT)
  assert.equal(socket, AGENT_DOCKER_FILTER_SOCKET_UNIT)
  assert.equal(filter, AGENT_DOCKER_FILTER_SERVICE_UNIT)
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
  const agentCopy = at(`install -o mcloud-agent -g mcloud-agent -m 0755 /tmp/mcloud-agent.download ${AGENT_BIN_PATH}`)
  const filterCopy = at(`install -o root -g root -m 0755 /tmp/mcloud-agent.download ${AGENT_DOCKER_FILTER_PATH}`)
  assert.ok(at('useradd --system') >= 0 && at('useradd --system') < agentCopy, 'the user exists before it owns anything')
  assert.ok(at('chmod 700 /var/lib/mcloud/agent') >= 0)
  assert.ok(at('curl -fsSL') < at('sha256sum -c'))
  assert.ok(at('sha256sum -c') < agentCopy && at('sha256sum -c') < filterCopy)
  assert.ok(agentCopy < at('daemon-reload') && filterCopy < at('daemon-reload'))
  assert.ok(at('chown -R mcloud-agent:mcloud-agent /var/lib/mcloud/agent /var/lib/mcloud/bin') > 0)
  assert.ok(at('daemon-reload') < at('enable --now docker mcloud-docker-filter.socket mcloud-agent'))
  assert.ok(steps[at('sha256sum -c')].includes(`echo "${SHA}  /tmp/mcloud-agent.download" | sha256sum -c -`))
  assert.ok(!script.includes('/usr/local/bin/mcloud-agent'), 'the agent no longer lives in /usr/local/bin')
  // Nothing outside that one entry may touch the binary or the service. (The preflight script's
  // file contents mention sha256sum too, so count in the commands cloud-init runs.)
  assert.equal(ud.split('runcmd:\n')[1].split('sha256sum').length - 1, 1)
  assert.equal(ud.split('systemctl enable').length - 1, 1)
})

test('a token with quotes and newlines cannot break out of its scalar', () => {
  const token = 'x"\n  - path: "/etc/evil"\n#\\'
  const ud = agentUserData({ platformUrl: 'https://mcloud.example', token, release })
  assert.equal(ud.split('\n').length, 21)
  assert.equal(ud.split('\n').filter((l) => l.startsWith('  - path:')).length, 5)
  assert.ok(!ud.includes('/etc/evil"\n'))
  assert.equal(JSON.parse(contents(ud)[0]).enrolToken, token)
})

test('the embedded units are byte-identical to the agent package units', () => {
  const file = (name: string) => readFileSync(path.join(import.meta.dirname, '../../../../tools/server-agent', name), 'utf8')
  assert.equal(AGENT_SERVICE_UNIT, file('mcloud-agent.service'))
  assert.equal(AGENT_DOCKER_FILTER_SOCKET_UNIT, file('mcloud-docker-filter.socket'))
  assert.equal(AGENT_DOCKER_FILTER_SERVICE_UNIT, file('mcloud-docker-filter.service'))
})

// SPI-94: the agent is not root, and Docker is reached only through the filter.
test('the agent runs as its own user, from a folder it owns, through the Docker filter', () => {
  assert.match(AGENT_SERVICE_UNIT, /^User=mcloud-agent$/m)
  assert.match(AGENT_SERVICE_UNIT, new RegExp(`^ExecStart=${AGENT_BIN_PATH}$`, 'm'))
  assert.match(AGENT_SERVICE_UNIT, new RegExp(`^Environment=MCLOUD_AGENT_BIN=${AGENT_BIN_PATH}$`, 'm'))
  assert.match(AGENT_SERVICE_UNIT, /^StateDirectory=mcloud\/agent mcloud\/bin$/m, 'its binary folder is its own')
  assert.match(AGENT_SERVICE_UNIT, /^Environment=MCLOUD_DOCKER_SOCKET=\/run\/mcloud\/docker\.sock$/m)
  assert.match(AGENT_SERVICE_UNIT, /^Requires=mcloud-docker-filter\.socket$/m)
  assert.doesNotMatch(AGENT_SERVICE_UNIT, /ReadWritePaths|docker\.sock.*\/var\/run|SupplementaryGroups/)
  assert.match(AGENT_DOCKER_FILTER_SOCKET_UNIT, /^ListenStream=\/run\/mcloud\/docker\.sock$/m)
  assert.match(AGENT_DOCKER_FILTER_SOCKET_UNIT, /^SocketGroup=mcloud-agent$/m)
  assert.match(AGENT_DOCKER_FILTER_SOCKET_UNIT, /^SocketMode=0660$/m)
  assert.match(AGENT_DOCKER_FILTER_SERVICE_UNIT, new RegExp(`^ExecStart=${AGENT_DOCKER_FILTER_PATH} docker-filter$`, 'm'))
  assert.ok(!AGENT_DOCKER_FILTER_PATH.startsWith('/var/lib/mcloud'), 'root never runs a binary the agent can write')
})

test('the user setup creates the user and group only when missing', () => {
  const run = (present: { group: boolean; user: boolean }) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agent-user-'))
    try {
      const log = path.join(dir, 'log')
      writeFileSync(log, '')
      const stub = (name: string, body: string) => writeFileSync(path.join(dir, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 })
      stub('getent', present.group ? 'exit 0' : 'exit 2')
      stub('id', present.user ? 'echo 999' : 'exit 1')
      stub('groupadd', `echo "groupadd $*" >> '${log}'`)
      stub('useradd', `echo "useradd $*" >> '${log}'`)
      const r = spawnSync('/bin/sh', ['-eu', '-c', AGENT_USER_SETUP], { env: { PATH: dir }, encoding: 'utf8' })
      assert.equal(r.status, 0, r.stderr)
      return readFileSync(log, 'utf8').trim()
    } finally {
      rmSync(dir, { recursive: true })
    }
  }
  assert.equal(run({ group: true, user: true }), '')
  assert.equal(
    run({ group: false, user: false }),
    'groupadd --system mcloud-agent\nuseradd --system --gid mcloud-agent --home-dir /var/lib/mcloud --no-create-home --shell /usr/sbin/nologin mcloud-agent',
  )
  assert.equal(run({ group: true, user: false }).split('\n').length, 1)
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
