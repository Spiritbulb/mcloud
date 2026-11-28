// apps/web/lib/server-agent/agent-logic.ts
// Pure rules for the server panel: formatting, input validation, and what needs attention.
// No I/O and no Node imports, so client components can use it too; tested in agent-logic.test.ts.
// Request signing lives in agent-signing.ts because it needs node:crypto.
//
// The agent re-checks everything it is sent. These checks exist so people get a clear message
// before a request leaves, and so the server actions never forward input that was not validated.
import type { AttentionEntry } from '@mcloud/ui/kit/attention-list'
import type { BadgeTone } from '@mcloud/ui/kit/badge'
import type {
  AgentContainer,
  AgentDomain,
  AgentHealth,
  ContainerState,
  DnsStatus,
  HttpsStatus,
  FirewallProtocol,
  NewFirewallRule,
  RunContainerInput,
} from './types'

export const AGENT_PORT_DEFAULT = 7443
/** Ports the platform owns on every server: SSH, the web proxy, and the agent itself. */
export const RESERVED_HOST_PORTS: readonly number[] = [22, 80, 443, AGENT_PORT_DEFAULT]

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

// ---- Validation. Each returns an error message, or null when the input is fine. ----

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/

export function normalizeDomain(input: string): string {
  return input.trim().toLowerCase().replace(/\.$/, '')
}

export function validateDomain(input: string): string | null {
  const d = normalizeDomain(input)
  if (!d) return 'Enter a domain name.'
  if (d.length > 253) return 'That domain name is too long.'
  if (/[/:@\s*]/.test(d)) return 'Enter just the domain name, such as shop.example.co.ke, without https:// or a path.'
  const labels = d.split('.')
  if (labels.length < 2) return 'Enter a full domain name, such as shop.example.co.ke.'
  if (!labels.every((l) => LABEL.test(l))) return 'Domain names use letters, numbers and hyphens, in parts separated by dots.'
  if (/^\d+$/.test(labels[labels.length - 1])) return 'Enter a domain name, not an IP address.'
  return null
}

const NAME_COMPONENT = '[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*'
const IMAGE_REF = new RegExp(
  `^${NAME_COMPONENT}(?::\\d{1,5})?(?:/${NAME_COMPONENT})*(?::[A-Za-z0-9_][A-Za-z0-9_.-]{0,127})?(?:@sha256:[a-f0-9]{64})?$`,
)

export function validateImageRef(input: string): string | null {
  const ref = input.trim()
  if (!ref) return 'Enter an image name, such as nginx:alpine.'
  if (ref.length > 255) return 'That image name is too long.'
  if (!IMAGE_REF.test(ref)) return 'That does not look like a Docker image name. Use lowercase names such as nginx:alpine or ghcr.io/owner/app:1.2.'
  return null
}

export function validateContainerName(input: string): string | null {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/.test(input)) {
    return 'Container names use letters, numbers, dots, dashes and underscores, and start with a letter or number.'
  }
  return null
}

export function isValidPort(port: unknown): port is number {
  return typeof port === 'number' && Number.isInteger(port) && port >= 1 && port <= 65535
}

export function validateHostPort(port: unknown): string | null {
  if (!isValidPort(port)) return 'Ports are numbers from 1 to 65535.'
  if (RESERVED_HOST_PORTS.includes(port)) return `Port ${port} is used by the server itself. Pick another one.`
  return null
}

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

export function validateRunInput(input: RunContainerInput): string | null {
  const imageError = validateImageRef(input.image)
  if (imageError) return imageError
  if (input.name) {
    const nameError = validateContainerName(input.name)
    if (nameError) return nameError
  }
  if (input.ports.length > 20) return 'Publish at most 20 ports.'
  const seen = new Set<number>()
  for (const p of input.ports) {
    if (!isValidPort(p.container)) return 'Ports are numbers from 1 to 65535.'
    const hostError = validateHostPort(p.host)
    if (hostError) return hostError
    if (seen.has(p.host)) return `Port ${p.host} is used twice.`
    seen.add(p.host)
  }
  return null
}

const IPV4 = /^(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/

export function isIpv4(value: string): boolean {
  return IPV4.test(value)
}

/** "anywhere", an IPv4 address, or an IPv4 range like 41.80.0.0/16. */
export function validateFirewallSource(source: string): string | null {
  if (source === 'anywhere') return null
  const [ip, prefix, ...rest] = source.split('/')
  if (rest.length > 0 || !isIpv4(ip)) return 'Enter an IPv4 address (203.0.113.7) or a range (203.0.113.0/24).'
  if (prefix !== undefined && !(/^\d{1,2}$/.test(prefix) && Number(prefix) <= 32)) return 'A range ends in /0 to /32.'
  return null
}

/** Checks a new firewall rule and returns the cleaned rule, or an error. */
export function checkFirewallRule(input: { port: unknown; protocol: unknown; source: unknown }):
  | { rule: NewFirewallRule; error: null }
  | { rule: null; error: string } {
  if (!isValidPort(input.port)) return { rule: null, error: 'Ports are numbers from 1 to 65535.' }
  if (input.port === AGENT_PORT_DEFAULT) return { rule: null, error: `Port ${AGENT_PORT_DEFAULT} belongs to the server agent and is managed for you.` }
  if (input.protocol !== 'tcp' && input.protocol !== 'udp') return { rule: null, error: 'Choose TCP or UDP.' }
  const raw = typeof input.source === 'string' ? input.source.trim() : ''
  const source = raw === '0.0.0.0/0' ? 'anywhere' : raw
  const sourceError = validateFirewallSource(source)
  if (sourceError) return { rule: null, error: sourceError }
  return { rule: { port: input.port, protocol: input.protocol as FirewallProtocol, source }, error: null }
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
