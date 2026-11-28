// apps/web/lib/server-agent/agent-cloud-init.ts
// The cloud-config user_data that installs the panel agent on a new server. Pure: the route
// decides whether to use it (agentInstallConfig) and mints the token. Every value is JSON-quoted
// (JSON is valid YAML), so nothing interpolated can break out of its scalar.
import { osFamilyOf } from '../new-server-logic'

export const AGENT_RELEASE: { version: string; url: string; sha256: string } = {
  version: '0.1.0',
  url: 'https://github.com/Spiritbulb/mcloud/releases/download/server-agent-v0.1.0/mcloud-agent-linux-x64',
  sha256: '',
}

type Release = typeof AGENT_RELEASE

const SHA256_RE = /^[0-9a-fA-F]{64}$/

/** null unless every piece of the install is switched on and pinned. */
export function agentInstallConfig(
  env: Record<string, string | undefined>,
  release: Release = AGENT_RELEASE,
): { platformUrl: string } | null {
  if (env.SERVER_AGENT_INSTALL !== '1') return null
  if (!env.SERVER_AGENT_SIGNING_KEY) return null
  if (!SHA256_RE.test(release.sha256)) return null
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
StateDirectory=mcloud/agent
StateDirectoryMode=0700

[Install]
WantedBy=multi-user.target
`

const q = (s: string) => JSON.stringify(s)

export function agentUserData(opts: { platformUrl: string; token: string; release: Release }): string {
  const { platformUrl, token, release } = opts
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
