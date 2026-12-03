// packages/agent-protocol/src/validation.ts
// Input rules shared by the panel and the agent. Each returns an error message, or null when fine.
// Pure, no Node imports.
import type { FirewallProtocol, NewFirewallRule, RunContainerInput } from './types'

export const AGENT_PORT_DEFAULT = 7443
/** Ports the platform owns on every server: SSH, the web proxy, and 7443 (formerly the agent's own port, kept reserved). */
export const RESERVED_HOST_PORTS: readonly number[] = [22, 80, 443, AGENT_PORT_DEFAULT]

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

/** Environment variable names the agent accepts for a container. */
export function isValidEnvName(name: string): boolean {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name)
}

export function isValidPort(port: unknown): port is number {
  return typeof port === 'number' && Number.isInteger(port) && port >= 1 && port <= 65535
}

export function validateHostPort(port: unknown): string | null {
  if (!isValidPort(port)) return 'Ports are numbers from 1 to 65535.'
  if (RESERVED_HOST_PORTS.includes(port)) return `Port ${port} is used by the server itself. Pick another one.`
  return null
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
