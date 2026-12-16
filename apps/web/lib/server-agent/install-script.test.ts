import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installScript, reinstallCommand } from './install-script.ts'
import {
  AGENT_BIN_PATH,
  AGENT_DOCKER_FILTER_PATH,
  AGENT_DOCKER_FILTER_SERVICE_UNIT,
  AGENT_DOCKER_FILTER_SOCKET_UNIT,
  AGENT_PREFLIGHT_SCRIPT,
  AGENT_RELEASE,
  AGENT_SERVICE_UNIT,
} from './agent-cloud-init.ts'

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
  assert.ok(s.includes(AGENT_DOCKER_FILTER_SOCKET_UNIT) && s.includes(AGENT_DOCKER_FILTER_SERVICE_UNIT), 'installs the Docker filter units')
  assert.ok(s.includes(AGENT_PREFLIGHT_SCRIPT), 'installs the rollback script')
  assert.match(s, /chmod 0755 \/usr\/local\/lib\/mcloud\/agent-preflight\.sh/)
  assert.match(s, /rm -rf \/var\/lib\/mcloud\/agent\/\*/, 'wipes the old state so the agent enrols again')
  assert.ok(s.indexOf('sha256sum -c') < s.indexOf('install -o'), 'checks the hash before installing')
  assert.match(s, new RegExp(`install -o mcloud-agent -g mcloud-agent -m 0755 "\\$tmp" ${AGENT_BIN_PATH}`))
  assert.match(s, new RegExp(`install -o root -g root -m 0755 "\\$tmp" ${AGENT_DOCKER_FILTER_PATH}`))
  assert.ok(s.indexOf('useradd --system') < s.indexOf('install -o mcloud-agent'), 'the user exists before it owns anything')
  assert.match(s, /rm -f .*\/usr\/local\/bin\/mcloud-agent /, 'removes the old root copy')
  assert.match(s, /systemctl enable docker mcloud-docker-filter\.socket mcloud-agent/)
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

test('reinstallCommand pipes the platform script to sh with the token, sudo after the pipe', () => {
  assert.equal(reinstallCommand(PLATFORM, TOKEN), `curl -fsSL ${PLATFORM}/api/agent/install | sudo MCLOUD_ENROL_TOKEN=${TOKEN} sh`)
  assert.equal(reinstallCommand(PLATFORM, TOKEN, { sudo: false }), `curl -fsSL ${PLATFORM}/api/agent/install | MCLOUD_ENROL_TOKEN=${TOKEN} sh`)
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

// The script cannot run whole in a test (root, docker, systemd), so run the part that carries the
// protected list: the read before the wipe and the printf that writes the new config.json.
function roundTrip(oldConfig: string | null): string {
  const s = installScript({ platformUrl: PLATFORM, release: AGENT_RELEASE })
  const read = s.slice(s.indexOf('# protected:begin'), s.indexOf('# protected:end'))
  const write = s.split('\n').find((l) => l.includes('printf \'{"platformUrl"'))!
  assert.ok(read && write)
  const dir = mkdtempSync(join(tmpdir(), 'agent-'))
  try {
    if (oldConfig !== null) writeFileSync(join(dir, 'config.json'), oldConfig)
    const program = `token=${TOKEN}\n${read}\n${write.replace(/\/var\/lib\/mcloud\/agent/g, dir)}`.replace(/\/var\/lib\/mcloud\/agent/g, dir)
    const r = spawnSync('sh', ['-eu'], { input: program, encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
    return readFileSync(join(dir, 'config.json'), 'utf8')
  } finally {
    rmSync(dir, { recursive: true })
  }
}

test('install script keeps protected across a reinstall', () => {
  const written = roundTrip('{"platformUrl":"https://old.example","enrolToken":"x","protected":["dokploy","dokploy-postgres"]}')
  assert.deepEqual(JSON.parse(written), { platformUrl: PLATFORM, enrolToken: TOKEN, protected: ['dokploy', 'dokploy-postgres'] })
  // a hand-edited, multi-line file
  const pretty = roundTrip('{\n  "platformUrl": "https://old.example",\n  "protected": [\n    "staging-web",\n    "a.b_c-1"\n  ]\n}\n')
  assert.deepEqual(JSON.parse(pretty).protected, ['staging-web', 'a.b_c-1'])
  assert.deepEqual(JSON.parse(roundTrip('{"protected":[]}')).protected, [])
})

test('install script writes no protected key when there was none, or it is unsafe', () => {
  for (const old of [null, '{"platformUrl":"https://x.example"}', '{"protected":["a\\"b"]}', '{"protected":["$(id)"]}', '{"protected":"web"}', 'not json']) {
    const w = JSON.parse(roundTrip(old))
    assert.deepEqual(w, { platformUrl: PLATFORM, enrolToken: TOKEN }, String(old))
  }
})

test('install script opens no port 7443: the agent dials out and listens on nothing', () => {
  const s = installScript({ platformUrl: PLATFORM, release: AGENT_RELEASE })
  assert.ok(!s.includes('7443'))
  assert.doesNotMatch(s, /ufw|iptables|firewall-cmd|nft /)
})

// Run the package step with stand-in commands: which packages get installed for what is present.
function packagesInstalled(present: string[]): string {
  const s = installScript({ platformUrl: PLATFORM, release: AGENT_RELEASE })
  const step = s.slice(s.indexOf('# packages:begin'), s.indexOf('# packages:end'))
  assert.ok(step)
  const dir = mkdtempSync(join(tmpdir(), 'agent-pkgs-'))
  try {
    const log = join(dir, 'log')
    writeFileSync(log, '')
    const stub = (name: string, body: string) => {
      writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 })
    }
    stub('apt-get', `echo "apt-get $*" >> '${log}'`)
    for (const cmd of present) stub(cmd, 'exit 0')
    // Only the stand-ins and the shell's own builtins are on PATH, so a real docker or curl cannot leak in.
    const r = spawnSync('/bin/sh', ['-eu'], { input: step, env: { PATH: dir }, encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
    return readFileSync(log, 'utf8').split('\n').filter((l) => l.includes('install')).join('\n')
  } finally {
    rmSync(dir, { recursive: true })
  }
}

test('install script installs only what is missing: curl alone when Docker is there', () => {
  assert.equal(packagesInstalled(['docker', 'curl']), '')
  assert.equal(packagesInstalled(['docker']), 'apt-get install -y curl')
  assert.equal(packagesInstalled(['curl']), 'apt-get install -y docker.io curl')
  assert.equal(packagesInstalled([]), 'apt-get install -y docker.io curl')
})

// SPI-86 finding 1: run as a normal user, the script says how to use sudo, and changes nothing.
test('run without root, the script shows the sudo form and stops', () => {
  const s = installScript({ platformUrl: PLATFORM, release: AGENT_RELEASE })
  const dir = mkdtempSync(join(tmpdir(), 'agent-noroot-'))
  try {
    writeFileSync(join(dir, 'id'), '#!/bin/sh\necho 1000\n', { mode: 0o755 })
    const r = spawnSync('/bin/sh', [], { input: s, env: { PATH: `${dir}:/usr/bin:/bin`, MCLOUD_ENROL_TOKEN: TOKEN }, encoding: 'utf8' })
    assert.equal(r.status, 1)
    assert.ok(r.stderr.includes(`curl -fsSL ${PLATFORM}/api/agent/install | sudo MCLOUD_ENROL_TOKEN=<token> sh`), r.stderr)
    assert.ok(!r.stderr.includes(TOKEN), 'the token is not echoed')
  } finally {
    rmSync(dir, { recursive: true })
  }
})

// SPI-86 finding 3: no systemd or no way to get Docker fails before anything is downloaded or wiped.
test('the script checks for systemd, useradd and apt first, before it changes anything', () => {
  const s = installScript({ platformUrl: PLATFORM, release: AGENT_RELEASE })
  const checks = s.slice(s.indexOf('# checks:begin'), s.indexOf('# checks:end'))
  assert.ok(checks && s.indexOf('# checks:end') < s.indexOf('# packages:begin'))
  const run = (opts: { systemd: boolean; present: string[] }) => {
    const dir = mkdtempSync(join(tmpdir(), 'agent-checks-'))
    try {
      const sd = join(dir, 'systemd')
      if (opts.systemd) mkdirSync(sd)
      for (const cmd of opts.present) writeFileSync(join(dir, cmd), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
      const program = checks.replaceAll('/run/systemd/system', sd)
      return spawnSync('/bin/sh', ['-eu'], { input: program, env: { PATH: dir }, encoding: 'utf8' })
    } finally {
      rmSync(dir, { recursive: true })
    }
  }
  assert.equal(run({ systemd: true, present: ['systemctl', 'useradd', 'apt-get'] }).status, 0)
  assert.equal(run({ systemd: true, present: ['systemctl', 'useradd', 'docker', 'curl'] }).status, 0)
  assert.match(run({ systemd: false, present: ['systemctl', 'useradd', 'apt-get'] }).stderr, /systemd/)
  assert.match(run({ systemd: true, present: ['useradd', 'apt-get'] }).stderr, /systemd/)
  assert.match(run({ systemd: true, present: ['systemctl', 'apt-get'] }).stderr, /useradd/)
  assert.match(run({ systemd: true, present: ['systemctl', 'useradd', 'docker'] }).stderr, /apt-get/)
})
