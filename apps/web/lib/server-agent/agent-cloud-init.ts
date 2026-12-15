// apps/web/lib/server-agent/agent-cloud-init.ts
// The cloud-config user_data that installs the panel agent on a new server. Pure: the route
// decides whether to use it (agentInstallConfig) and mints the token. Every value is JSON-quoted
// (JSON is valid YAML), so nothing interpolated can break out of its scalar.
import { osFamilyOf } from '../new-server-logic'

export const AGENT_RELEASE: { version: string; url: string; sha256: string } = {
  version: '0.5.2-rc.1',
  url: 'https://github.com/Spiritbulb/mcloud/releases/download/server-agent-v0.5.2-rc.1/mcloud-agent-linux-x64',
  sha256: 'c6b39fc8aecd0da75a4d143d80a46260c1fe4bb2f0aa5b94f063e528cd9a56e0',
}

type Release = typeof AGENT_RELEASE

const RELEASE_SHA256_RE = /^[0-9a-f]{64}$/
// RFC 3986 characters only; no backtick, `$` or `"`, which the shell or the echo below would act on.
const RELEASE_URL_RE = /^https:\/\/[A-Za-z0-9._~:/?#@!&'()*+,;=%-]+$/

/** Throws unless the release is safe to interpolate into the install script. */
export function assertSafeRelease(release: Release): void {
  if (!RELEASE_SHA256_RE.test(release.sha256)) throw new Error('agent release sha256 must be 64 lowercase hex characters')
  if (!RELEASE_URL_RE.test(release.url)) throw new Error('agent release url must be https and plain URL characters')
}

/** null unless every piece of the install is switched on and pinned. */
export function agentInstallConfig(
  env: Record<string, string | undefined>,
  release: Release = AGENT_RELEASE,
): { platformUrl: string } | null {
  if (env.SERVER_AGENT_INSTALL !== '1') return null
  if (!env.SERVER_AGENT_SIGNING_KEY) return null
  try {
    assertSafeRelease(release)
  } catch {
    return null
  }
  let url: URL
  try {
    url = new URL(env.SERVER_AGENT_PLATFORM_URL ?? '')
  } catch {
    return null
  }
  if (url.protocol !== 'https:') return null
  return { platformUrl: url.origin }
}

/**
 * Templates with Docker and the agent already installed (the prepared image, docs/server-agent.md):
 * comma-separated template uuids in SERVER_AGENT_PREPARED_TEMPLATES.
 */
export function isPreparedTemplate(templateUuid: string, env: Record<string, string | undefined>): boolean {
  return (env.SERVER_AGENT_PREPARED_TEMPLATES ?? '').split(',').map((s) => s.trim()).filter(Boolean).includes(templateUuid)
}

export function isAgentTemplate(title: string): boolean {
  const family = osFamilyOf(title)
  return family === 'ubuntu' || family === 'debian'
}

// The agent runs as its own user (docs/server-agent.md, "Running without root"): its binary lives in a
// directory it owns so it can update itself, and it reaches Docker only through the filter, which is
// a separate root-owned copy of the same binary started from its own socket.
export const AGENT_USER = 'mcloud-agent'
export const AGENT_BIN_PATH = '/var/lib/mcloud/bin/mcloud-agent'
export const AGENT_DOCKER_FILTER_PATH = '/usr/local/lib/mcloud/mcloud-docker-filter'

/** Creates the agent's system user and group if they are missing. One shell command. */
export const AGENT_USER_SETUP =
  `{ getent group ${AGENT_USER} >/dev/null || groupadd --system ${AGENT_USER}; } && ` +
  `{ id -u ${AGENT_USER} >/dev/null 2>&1 || useradd --system --gid ${AGENT_USER} --home-dir /var/lib/mcloud --no-create-home --shell /usr/sbin/nologin ${AGENT_USER}; }`

// Must stay byte-identical to tools/server-agent/mcloud-agent.service (a test enforces it).
export const AGENT_SERVICE_UNIT = `[Unit]
Description=Menengai Cloud server agent
After=network-online.target docker.service mcloud-docker-filter.socket
Wants=network-online.target
Requires=mcloud-docker-filter.socket

[Service]
# Runs as its own user, not root. It reaches Docker only through the filter's socket, which lets
# through the calls it makes and refuses anything that would reach the host (docs/server-agent.md).
User=mcloud-agent
Group=mcloud-agent
Environment=MCLOUD_DOCKER_SOCKET=/run/mcloud/docker.sock
Environment=MCLOUD_AGENT_BIN=/var/lib/mcloud/bin/mcloud-agent
ExecStartPre=-/usr/local/lib/mcloud/agent-preflight.sh
ExecStart=/var/lib/mcloud/bin/mcloud-agent
Restart=always
RestartSec=5
RestartPreventExitStatus=78
# Its state, and its own binary so it can update itself without root.
StateDirectory=mcloud/agent mcloud/bin
StateDirectoryMode=0700
NoNewPrivileges=yes
CapabilityBoundingSet=
AmbientCapabilities=
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectKernelLogs=yes
ProtectControlGroups=yes
ProtectClock=yes
ProtectHostname=yes
RestrictSUIDSGID=yes
RestrictNamespaces=yes
RestrictRealtime=yes
LockPersonality=yes
SystemCallArchitectures=native

[Install]
WantedBy=multi-user.target
`

// Must stay byte-identical to tools/server-agent/mcloud-docker-filter.socket (a test enforces it).
export const AGENT_DOCKER_FILTER_SOCKET_UNIT = `[Unit]
Description=Menengai Cloud Docker filter socket (for the server agent)

[Socket]
ListenStream=/run/mcloud/docker.sock
SocketUser=root
SocketGroup=mcloud-agent
SocketMode=0660
DirectoryMode=0755

[Install]
WantedBy=sockets.target
`

// Must stay byte-identical to tools/server-agent/mcloud-docker-filter.service (a test enforces it).
export const AGENT_DOCKER_FILTER_SERVICE_UNIT = `[Unit]
Description=Menengai Cloud Docker filter (lets the server agent use only what it needs)
Requires=mcloud-docker-filter.socket
After=docker.service

[Service]
# Root, because it talks to Docker's own socket. A separate root-owned copy of the agent binary: the
# agent can replace its own binary when it updates, so root never runs that one.
ExecStart=/usr/local/lib/mcloud/mcloud-docker-filter docker-filter
Environment=MCLOUD_AGENT_USER=mcloud-agent
Restart=always
RestartSec=2
NoNewPrivileges=yes
CapabilityBoundingSet=
AmbientCapabilities=
PrivateNetwork=yes
RestrictAddressFamilies=AF_UNIX
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectKernelLogs=yes
ProtectControlGroups=yes
ProtectClock=yes
ProtectHostname=yes
RestrictSUIDSGID=yes
RestrictNamespaces=yes
RestrictRealtime=yes
LockPersonality=yes
SystemCallArchitectures=native
`

// Must stay byte-identical to tools/server-agent/agent-preflight.sh (a test enforces it). Runs before
// every start and puts the previous binary back when an update never starts (docs/server-agent.md).
export const AGENT_PREFLIGHT_SCRIPT = `#!/bin/sh
# Runs before every start of mcloud-agent (ExecStartPre in mcloud-agent.service). After an update the
# agent writes update-pending; each start that never reached "healthy" adds one, and on the fourth
# start the previous binary is put back. A healthy agent removes the marker after 30 seconds.
BIN="\${MCLOUD_AGENT_BIN:-/var/lib/mcloud/bin/mcloud-agent}"
MARK="\${MCLOUD_AGENT_DIR:-/var/lib/mcloud/agent}/update-pending"
[ -f "$MARK" ] || exit 0
n="$(cat "$MARK" 2>/dev/null)"
case "$n" in ''|*[!0-9]*) n=0 ;; esac
if [ "$n" -ge 3 ]; then
  if [ -f "$BIN.previous" ]; then
    # Remember the rejected binary so the same release is never installed again from an offer.
    sha256sum "$BIN" 2>/dev/null | cut -d' ' -f1 >> "\${MCLOUD_AGENT_DIR:-/var/lib/mcloud/agent}/update-rejected" || true
    mv -f "$BIN.previous" "$BIN"
    echo "mcloud-agent: the update did not start 3 times; restored the previous version" >&2
  fi
  rm -f "$MARK"
  exit 0
fi
echo $((n + 1)) > "$MARK"
exit 0
`

export const AGENT_PREFLIGHT_PATH = '/usr/local/lib/mcloud/agent-preflight.sh'

const q = (s: string) => JSON.stringify(s)

export function agentUserData(opts: { platformUrl: string; token: string; release: Release; prepared?: boolean }): string {
  const { platformUrl, token, release } = opts
  assertSafeRelease(release)
  const config = JSON.stringify({ platformUrl, enrolToken: token })
  if (opts.prepared) {
    // Docker, the binary, the unit and the preflight script are in the image; the agent updates
    // itself to the pinned release on its first heartbeat.
    return [
      '#cloud-config',
      'write_files:',
      '  - path: "/var/lib/mcloud/agent/config.json"',
      "    permissions: '0600'",
      `    content: ${q(config)}`,
      'runcmd:',
      `  - ${JSON.stringify(['sh', '-c', 'chmod 700 /var/lib/mcloud/agent && systemctl enable --now mcloud-agent'])}`,
      '',
    ].join('\n')
  }
  const tmp = '/tmp/mcloud-agent.download'
  // One entry, one && chain: a failed download or hash check stops everything after it, so no
  // binary is installed and the service is never started. (Separate runcmd entries would each run.)
  const install = [
    AGENT_USER_SETUP,
    'mkdir -p /var/lib/mcloud/agent /var/lib/mcloud/bin',
    'chmod 700 /var/lib/mcloud/agent /var/lib/mcloud/bin',
    `curl -fsSL ${q(release.url)} -o ${tmp}`,
    `echo "${release.sha256}  ${tmp}" | sha256sum -c -`,
    `install -o ${AGENT_USER} -g ${AGENT_USER} -m 0755 ${tmp} ${AGENT_BIN_PATH}`,
    `install -o root -g root -m 0755 ${tmp} ${AGENT_DOCKER_FILTER_PATH}`,
    `chown -R ${AGENT_USER}:${AGENT_USER} /var/lib/mcloud/agent /var/lib/mcloud/bin`,
    `rm -f ${tmp}`,
    'systemctl daemon-reload',
    'systemctl enable --now docker mcloud-docker-filter.socket mcloud-agent',
  ].join(' && ')

  return [
    '#cloud-config',
    'packages: ["docker.io", "curl"]',
    'write_files:',
    '  - path: "/var/lib/mcloud/agent/config.json"',
    "    permissions: '0600'",
    `    content: ${q(config)}`,
    '  - path: "/etc/systemd/system/mcloud-agent.service"',
    "    permissions: '0644'",
    `    content: ${q(AGENT_SERVICE_UNIT)}`,
    '  - path: "/etc/systemd/system/mcloud-docker-filter.socket"',
    "    permissions: '0644'",
    `    content: ${q(AGENT_DOCKER_FILTER_SOCKET_UNIT)}`,
    '  - path: "/etc/systemd/system/mcloud-docker-filter.service"',
    "    permissions: '0644'",
    `    content: ${q(AGENT_DOCKER_FILTER_SERVICE_UNIT)}`,
    `  - path: ${q(AGENT_PREFLIGHT_PATH)}`,
    "    permissions: '0755'",
    `    content: ${q(AGENT_PREFLIGHT_SCRIPT)}`,
    'runcmd:',
    `  - ${JSON.stringify(['sh', '-c', install])}`,
    '',
  ].join('\n')
}
