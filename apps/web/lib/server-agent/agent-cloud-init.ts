// apps/web/lib/server-agent/agent-cloud-init.ts
// The cloud-config user_data that installs the panel agent on a new server. Pure: the route
// decides whether to use it (agentInstallConfig) and mints the token. Every value is JSON-quoted
// (JSON is valid YAML), so nothing interpolated can break out of its scalar.
import { osFamilyOf } from '../new-server-logic'

export const AGENT_RELEASE: { version: string; url: string; sha256: string } = {
  version: '0.2.0',
  url: 'https://github.com/Spiritbulb/mcloud/releases/download/server-agent-v0.2.0/mcloud-agent-linux-x64',
  sha256: 'bdb024c8b7e2e0190e722ec8afa9ca62a52addb93128293aea46fc1a014642ee',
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

export function isAgentTemplate(title: string): boolean {
  const family = osFamilyOf(title)
  return family === 'ubuntu' || family === 'debian'
}

// Must stay byte-identical to tools/server-agent/mcloud-agent.service (a test enforces it).
export const AGENT_SERVICE_UNIT = `[Unit]
Description=Menengai Cloud server agent
After=network-online.target docker.service
Wants=network-online.target

[Service]
ExecStart=/usr/local/bin/mcloud-agent
Restart=always
RestartSec=5
RestartPreventExitStatus=78
StateDirectory=mcloud/agent
StateDirectoryMode=0700

[Install]
WantedBy=multi-user.target
`

const q = (s: string) => JSON.stringify(s)

export function agentUserData(opts: { platformUrl: string; token: string; release: Release }): string {
  const { platformUrl, token, release } = opts
  assertSafeRelease(release)
  const tmp = '/tmp/mcloud-agent.download'
  // One entry, one && chain: a failed download or hash check stops everything after it, so no
  // binary is installed and the service is never started. (Separate runcmd entries would each run.)
  const install = [
    'mkdir -p /var/lib/mcloud/agent',
    'chmod 700 /var/lib/mcloud/agent',
    `curl -fsSL ${q(release.url)} -o ${tmp}`,
    `echo "${release.sha256}  ${tmp}" | sha256sum -c -`,
    `install -m 0755 ${tmp} /usr/local/bin/mcloud-agent`,
    `rm -f ${tmp}`,
    'systemctl daemon-reload',
    'systemctl enable --now docker mcloud-agent',
  ].join(' && ')
  const config = JSON.stringify({ platformUrl, enrolToken: token })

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
    'runcmd:',
    `  - ${JSON.stringify(['sh', '-c', install])}`,
    '',
  ].join('\n')
}
