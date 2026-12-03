// apps/web/lib/server-agent/mock.ts
// An in-memory stand-in for a server agent, used when SERVER_AGENT_MODE=mock (local development and
// staging, until real servers run the agent). It follows the contract in docs/server-agent.md,
// including its failure cases, so the panel's error handling gets exercised too. State lives per
// server uuid for the life of the process and resets on restart.
import { AGENT_PORT_DEFAULT, RESERVED_HOST_PORTS } from './agent-logic'
import { ALL_FEATURES } from '@mcloud/agent-protocol/features'
import {
  AgentError,
  type AgentApi,
  type AgentApp,
  type AgentContainer,
  type AgentDomain,
  type AgentFirewall,
  type AppCategory,
  type ContainerAction,
  type DomainTarget,
  type FirewallRule,
  type NewFirewallRule,
  type RunContainerInput,
} from './types'

type Recipe = { id: string; name: string; description: string; category: AppCategory; image: string; port: number }

/** What a real agent offers to install. The mock keeps its own copy. */
export const MOCK_RECIPES: readonly Recipe[] = [
  { id: 'nginx', name: 'Nginx', description: 'Serve static files and simple sites.', category: 'web', image: 'nginx:alpine', port: 8080 },
  { id: 'postgres', name: 'PostgreSQL', description: 'Relational database. Its password is generated and kept on the server.', category: 'database', image: 'postgres:17', port: 5432 },
  { id: 'mariadb', name: 'MariaDB', description: 'MySQL-compatible database.', category: 'database', image: 'mariadb:11', port: 3306 },
  { id: 'redis', name: 'Redis', description: 'In-memory cache and queue.', category: 'database', image: 'redis:7-alpine', port: 6379 },
  { id: 'n8n', name: 'n8n', description: 'Workflow automation you host yourself.', category: 'tool', image: 'n8nio/n8n', port: 5678 },
]

type MockState = {
  startedAt: number
  ip: string
  containers: AgentContainer[]
  domains: AgentDomain[]
  rules: FirewallRule[]
  checks: Record<string, number>
  nextId: number
}

const store = globalThis as typeof globalThis & { __mcloudAgentMock?: Map<string, MockState> }

function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

const MB = 1024 ** 2
const GB = 1024 ** 3
const DAY = 86_400_000

function seed(ip: string, now: number): MockState {
  const c = (id: string, name: string, image: string, host: number, container: number, state: AgentContainer['state'], extra: Partial<AgentContainer> = {}): AgentContainer => ({
    id, name, image, state, status: state === 'running' ? 'Up 3 hours' : state === 'restarting' ? 'Restarting (1) 12 seconds ago' : 'Exited (0) 2 hours ago',
    ports: host ? [{ host, container, protocol: 'tcp' }] : [], cpuPercent: 0, memoryBytes: 0, restartCount: 0, ...extra,
  })
  return {
    startedAt: now - 3 * 3_600_000,
    ip,
    containers: [
      c('c-1', 'storefront', 'node:22-alpine', 3000, 3000, 'running', { cpuPercent: 6, memoryBytes: 312 * MB }),
      c('c-2', 'postgres', 'postgres:17', 5432, 5432, 'running', { cpuPercent: 2, memoryBytes: 410 * MB, app: 'postgres' }),
      c('c-0', 'dokploy', 'dokploy/dokploy:latest', 3001, 3000, 'running', { cpuPercent: 3, memoryBytes: 280 * MB, protected: true }),
      c('c-3', 'n8n', 'n8nio/n8n', 5678, 5678, 'restarting', { cpuPercent: 9, memoryBytes: 504 * MB, restartCount: 6, app: 'n8n' }),
    ],
    domains: [
      { domain: 'shop.example.co.ke', target: { container: 'storefront', port: 3000 }, dns: { status: 'ok', expectedIp: ip, foundIps: [ip] }, https: { status: 'active', expiresAt: new Date(now + 62 * DAY).toISOString() } },
      { domain: 'blog.example.co.ke', target: { container: 'storefront', port: 3000 }, dns: { status: 'ok', expectedIp: ip, foundIps: [ip] }, https: { status: 'failed', error: 'The certificate could not be renewed. Check that port 80 is reachable.' } },
    ],
    rules: [
      { id: 'r-ssh', port: 22, protocol: 'tcp', source: 'anywhere', label: 'SSH' },
      { id: 'r-http', port: 80, protocol: 'tcp', source: 'anywhere', label: 'Web' },
      { id: 'r-https', port: 443, protocol: 'tcp', source: 'anywhere', label: 'Web over HTTPS' },
      { id: 'r-agent', port: AGENT_PORT_DEFAULT, protocol: 'tcp', source: 'anywhere', label: 'Mcloud server agent', locked: true },
    ],
    checks: {},
    nextId: 10,
  }
}

function stateFor(uuid: string, ip: string): MockState {
  const all = (store.__mcloudAgentMock ??= new Map())
  let s = all.get(uuid)
  if (!s) all.set(uuid, (s = seed(ip, Date.now())))
  return s
}

/** Test hook: forget every mock server. */
export function resetMockAgents(): void {
  store.__mcloudAgentMock?.clear()
}

const PROTECTED_MESSAGE = "This container keeps the server running and can't be changed from the panel."

function find(s: MockState, name: string): AgentContainer {
  const c = s.containers.find((x) => x.name === name)
  if (!c) throw new AgentError('not_found', `There is no container called "${name}".`, 404)
  return c
}

function series(seedValue: number, base: number, spread: number, n = 30): number[] {
  const out: number[] = []
  let x = seedValue
  for (let i = 0; i < n; i++) {
    x = Math.imul(x ^ (x >>> 15), 2246822507) >>> 0
    out.push(Math.max(1, Math.min(99, Math.round(base + ((x % 1000) / 1000 - 0.5) * 2 * spread))))
  }
  return out
}

export function createMockAgentApi(serverUuid: string, ip = '203.0.113.24'): AgentApi {
  const s = () => stateFor(serverUuid, ip)
  const seedValue = hash(serverUuid)

  const run = (input: RunContainerInput, extra: Partial<AgentContainer> = {}): AgentContainer => {
    const st = s()
    const name = input.name || `${input.image.split('/').pop()!.split(':')[0]}-${st.nextId}`
    if (st.containers.some((x) => x.name === name)) throw new AgentError('conflict', `A container called "${name}" already exists.`, 409)
    for (const p of input.ports) {
      if (RESERVED_HOST_PORTS.includes(p.host)) throw new AgentError('invalid', `Port ${p.host} is used by the server itself.`, 400)
      const owner = st.containers.find((x) => x.ports.some((y) => y.host === p.host))
      if (owner) throw new AgentError('conflict', `Port ${p.host} is already used by "${owner.name}".`, 409)
    }
    const container: AgentContainer = {
      id: `c-${st.nextId++}`, name, image: input.image, state: 'running', status: 'Up a few seconds',
      ports: input.ports.map((p) => ({ ...p, protocol: 'tcp' as const })), cpuPercent: 1, memoryBytes: 60 * MB, restartCount: 0, ...extra,
    }
    st.containers.push(container)
    return container
  }

  const domainView = (d: AgentDomain): AgentDomain => structuredClone(d)

  return {
    async health() {
      return { version: 'mock-1', features: [...ALL_FEATURES], uptimeSeconds: Math.floor((Date.now() - s().startedAt) / 1000), docker: { installed: true, running: true, version: '27.0.0 (mock)' } }
    },
    async stats() {
      const st = s()
      const running = st.containers.filter((c) => c.state === 'running' || c.state === 'restarting')
      const mem = running.reduce((n, c) => n + c.memoryBytes, 0) + 380 * MB
      const cpu = Math.min(95, Math.round(running.reduce((n, c) => n + c.cpuPercent, 0) / 2) + 4)
      return {
        cpu: { percent: cpu, cores: 2 },
        memory: { usedBytes: mem, totalBytes: 4 * GB },
        disk: { usedBytes: 6 * GB + st.containers.length * 700 * MB, totalBytes: 80 * GB },
        network: { outBytesMonth: Math.floor(4.2 * GB) },
        history: { cpu: [...series(seedValue, 14, 8, 29), cpu], memory: [...series(seedValue ^ 7, Math.round((mem / (4 * GB)) * 100), 3, 29), Math.round((mem / (4 * GB)) * 100)] },
      }
    },

    async listContainers() {
      return structuredClone(s().containers)
    },
    async runContainer(input) {
      return structuredClone(run(input))
    },
    async containerAction(name: string, action: ContainerAction) {
      const st = s()
      const c = find(st, name)
      if (c.protected && action !== 'start') throw new AgentError('conflict', PROTECTED_MESSAGE, 409)
      if (action === 'remove') {
        if (st.domains.some((d) => d.target.container === name)) throw new AgentError('conflict', `"${name}" still receives traffic for a domain. Remove or move the domain first.`, 409)
        st.containers = st.containers.filter((x) => x !== c)
      } else if (action === 'stop') {
        c.state = 'exited'; c.status = 'Exited (0) a few seconds ago'; c.cpuPercent = 0; c.memoryBytes = 0
      } else {
        c.state = 'running'; c.status = 'Up a few seconds'; c.cpuPercent = 1; c.memoryBytes = 80 * MB
      }
    },
    async containerLogs(name: string, tail: number) {
      const c = find(s(), name)
      const now = new Date().toISOString()
      const lines = c.state === 'restarting'
        ? [`${now} starting ${c.name}`, `${now} Error: missing required setting N8N_ENCRYPTION_KEY`, `${now} exiting with code 1`]
        : [`${now} ${c.name} started`, `${now} listening on ${c.ports[0]?.container ?? 'no port'}`, `${now} GET / 200 4ms`]
      return lines.slice(-Math.max(1, Math.min(tail, 1000)))
    },

    async listApps(): Promise<AgentApp[]> {
      const st = s()
      return MOCK_RECIPES.map((r) => {
        const c = st.containers.find((x) => x.app === r.id)
        return { id: r.id, name: r.name, description: r.description, category: r.category, installed: Boolean(c), containerName: c?.name }
      })
    },
    async installApp(id: string) {
      const recipe = MOCK_RECIPES.find((r) => r.id === id)
      if (!recipe) throw new AgentError('not_found', `There is no app called "${id}".`, 404)
      if (s().containers.some((c) => c.app === id)) throw new AgentError('conflict', `${recipe.name} is already installed.`, 409)
      return structuredClone(run({ image: recipe.image, name: id, ports: [{ host: recipe.port, container: recipe.port }], env: {} }, { app: id }))
    },

    async listDomains() {
      return s().domains.map(domainView)
    },
    async addDomain(domain: string, target: DomainTarget) {
      const st = s()
      if (st.domains.some((d) => d.domain === domain)) throw new AgentError('conflict', `${domain} is already set up on this server.`, 409)
      if (!st.containers.some((c) => c.name === target.container)) throw new AgentError('not_found', `There is no container called "${target.container}".`, 404)
      const d: AgentDomain = { domain, target, dns: { status: 'pending', expectedIp: st.ip, foundIps: [] }, https: { status: 'pending' } }
      st.domains.push(d)
      return domainView(d)
    },
    async checkDomain(domain: string) {
      const st = s()
      const d = st.domains.find((x) => x.domain === domain)
      if (!d) throw new AgentError('not_found', `${domain} is not set up on this server.`, 404)
      // The mock "propagates" on the second check, so the pending state is visible first.
      st.checks[domain] = (st.checks[domain] ?? 0) + 1
      if (st.checks[domain] >= 2) {
        d.dns = { status: 'ok', expectedIp: st.ip, foundIps: [st.ip] }
        d.https = { status: 'active', expiresAt: new Date(Date.now() + 90 * DAY).toISOString() }
      }
      return domainView(d)
    },
    async removeDomain(domain: string) {
      const st = s()
      if (!st.domains.some((d) => d.domain === domain)) throw new AgentError('not_found', `${domain} is not set up on this server.`, 404)
      st.domains = st.domains.filter((d) => d.domain !== domain)
    },

    async getFirewall(): Promise<AgentFirewall> {
      return { defaultPolicy: 'deny', rules: structuredClone(s().rules) }
    },
    async addFirewallRule(rule: NewFirewallRule) {
      const st = s()
      if (rule.port === AGENT_PORT_DEFAULT) throw new AgentError('invalid', `Port ${AGENT_PORT_DEFAULT} belongs to the server agent.`, 400)
      if (st.rules.some((r) => r.port === rule.port && r.protocol === rule.protocol && r.source === rule.source)) {
        throw new AgentError('conflict', 'That rule already exists.', 409)
      }
      const created: FirewallRule = { id: `r-${st.nextId++}`, ...rule }
      st.rules.push(created)
      return { ...created }
    },
    async removeFirewallRule(id: string) {
      const st = s()
      const rule = st.rules.find((r) => r.id === id)
      if (!rule) throw new AgentError('not_found', 'That rule was not found.', 404)
      if (rule.locked) throw new AgentError('invalid', 'The server needs this rule, so it cannot be removed.', 400)
      st.rules = st.rules.filter((r) => r !== rule)
    },
    async update() {
      // The mock agent has nothing to replace; it reports no `update` feature, so this is never offered.
    },
  }
}
