// apps/web/lib/server-agent/agent-logic.ts
// Pure rules for the server panel: formatting, input validation, and what needs attention.
// No I/O and no Node imports, so client components can use it too; tested in agent-logic.test.ts.
// Request signing lives in agent-signing.ts because it needs node:crypto.
//
// The agent re-checks everything it is sent. These checks exist so people get a clear message
// before a request leaves, and so the server actions never forward input that was not validated.
import type { AttentionEntry } from '@mcloud/ui/kit/attention-list'
import type { BadgeTone } from '@mcloud/ui/kit/badge'
import type { AgentContainer, AgentDomain, AgentHealth, ContainerState, DnsStatus, HttpsStatus } from './types'

// Input validation lives in @mcloud/agent-protocol so the agent runs the same rules; re-exported for importers.
export {
  AGENT_PORT_DEFAULT,
  RESERVED_HOST_PORTS,
  validateImageRef,
  validateContainerName,
  isValidPort,
  validateHostPort,
  validateRunInput,
  normalizeDomain,
  validateDomain,
  isIpv4,
  validateFirewallSource,
  checkFirewallRule,
} from '@mcloud/agent-protocol/validation'

// ---- Formatting ----

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let i = 0
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024
    i++
  }
  const digits = i === 0 || value >= 100 ? 0 : 1
  return `${value.toFixed(digits)} ${units[i]}`
}

export function percentOf(used: number, total: number): number {
  if (!(total > 0)) return 0
  return Math.min(100, Math.max(0, Math.round((used / total) * 100)))
}

export function containerTone(state: ContainerState): BadgeTone {
  switch (state) {
    case 'running': return 'success'
    case 'restarting': return 'warning'
    case 'paused': return 'info'
    default: return 'neutral'
  }
}

export function containerStateLabel(state: ContainerState): string {
  switch (state) {
    case 'running': return 'Running'
    case 'restarting': return 'Restarting'
    case 'paused': return 'Paused'
    case 'created': return 'Created'
    default: return 'Stopped'
  }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "1 Feb 2027", in UTC and without Intl, so the server and the browser always print the same text. */
export function formatDay(iso: string | undefined): string {
  const t = iso ? Date.parse(iso) : Number.NaN
  if (!Number.isFinite(t)) return ''
  const d = new Date(t)
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`
}

export function dnsStatusView(status: DnsStatus): { tone: BadgeTone; label: string } {
  switch (status) {
    case 'ok': return { tone: 'success', label: 'Points here' }
    case 'mismatch': return { tone: 'danger', label: 'Points elsewhere' }
    default: return { tone: 'warning', label: 'Waiting for DNS' }
  }
}

export function httpsStatusView(status: HttpsStatus): { tone: BadgeTone; label: string } {
  switch (status) {
    case 'active': return { tone: 'success', label: 'Active' }
    case 'failed': return { tone: 'danger', label: 'Failed' }
    default: return { tone: 'neutral', label: 'Waiting' }
  }
}

export function sourceLabel(source: string): string {
  return source === 'anywhere' ? 'Anywhere' : source
}

export function formatPorts(ports: { host: number; container: number }[]): string {
  if (ports.length === 0) return 'None'
  return ports.map((p) => (p.host === p.container ? String(p.host) : `${p.host}→${p.container}`)).join(', ')
}

// ---- Env text ----

export type EnvParse = { env: Record<string, string>; error: null } | { env: null; error: string }

const MAX_ENV_VARS = 50

/** Parses one KEY=VALUE per line. Blank lines and lines starting with # are ignored; spaces around the name and the value are dropped. */
export function parseEnvText(text: string): EnvParse {
  const env: Record<string, string> = {}
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq < 1) return { env: null, error: `Line ${i + 1}: write each variable as NAME=value.` }
    const key = line.slice(0, eq).trim()
    const value = line.slice(eq + 1).trim()
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) return { env: null, error: `Line ${i + 1}: "${key}" is not a valid variable name.` }
    if (key in env) return { env: null, error: `Line ${i + 1}: ${key} is set twice.` }
    if (value.length > 4096) return { env: null, error: `Line ${i + 1}: the value for ${key} is too long.` }
    env[key] = value
    if (Object.keys(env).length > MAX_ENV_VARS) return { env: null, error: `Use at most ${MAX_ENV_VARS} variables.` }
  }
  return { env, error: null }
}

// ---- What needs attention ----

export const CERT_WARNING_DAYS = 14
const DAY_MS = 24 * 60 * 60 * 1000

export function attentionItems(input: {
  health?: AgentHealth | null
  containers: AgentContainer[]
  domains: AgentDomain[]
  now: number
  /** `/org/<slug>/servers/<uuid>` */
  basePath: string
}): AttentionEntry[] {
  const items: AttentionEntry[] = []
  const apps = `${input.basePath}/apps`
  const network = `${input.basePath}/network`

  if (input.health && !input.health.docker.running) {
    items.push({
      id: 'docker-down',
      icon: 'error',
      title: 'Docker is not running on this server',
      detail: input.health.docker.installed ? 'Apps cannot start until Docker is back.' : 'Docker is not installed yet.',
      href: apps,
    })
  }
  for (const c of input.containers) {
    if (c.state === 'restarting') {
      items.push({ id: `restarting-${c.name}`, icon: 'sync_problem', title: `${c.name} keeps restarting`, detail: 'Open its logs to see why.', href: apps, action: 'View' })
    }
  }
  for (const d of input.domains) {
    if (d.https.status === 'failed') {
      items.push({ id: `https-${d.domain}`, icon: 'lock_open', title: `HTTPS is failing for ${d.domain}`, detail: d.https.error, href: network, action: 'Fix' })
    } else if (d.https.status === 'active' && d.https.expiresAt) {
      const days = Math.floor((Date.parse(d.https.expiresAt) - input.now) / DAY_MS)
      if (Number.isFinite(days) && days <= CERT_WARNING_DAYS) {
        items.push({
          id: `cert-${d.domain}`,
          icon: 'event_busy',
          title: days < 0 ? `The certificate for ${d.domain} has expired` : `The certificate for ${d.domain} expires in ${days} ${days === 1 ? 'day' : 'days'}`,
          detail: 'It renews on its own. If it has not, check the domain.',
          href: network,
        })
      }
    }
    if (d.dns.status === 'mismatch') {
      items.push({
        id: `dns-${d.domain}`,
        icon: 'dns',
        title: `${d.domain} points somewhere else`,
        detail: d.dns.foundIps.length > 0 ? `It resolves to ${d.dns.foundIps.join(', ')}, not ${d.dns.expectedIp}.` : `It should point to ${d.dns.expectedIp}.`,
        href: network,
      })
    }
  }
  return items
}
