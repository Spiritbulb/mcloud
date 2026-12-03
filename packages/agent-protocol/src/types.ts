// packages/agent-protocol/src/types.ts
// Shapes of the server agent's HTTP API (v1). The contract is written up in docs/server-agent.md;
// change both together. Plain types only, so client components can import them.

export type AgentFeature = 'stats' | 'containers' | 'apps' | 'domains' | 'firewall' | 'update'

export type AgentHealth = {
  version: string
  /** What this agent can do. Absent on older agents, which means all of it. */
  features?: AgentFeature[]
  uptimeSeconds: number
  docker: { installed: boolean; running: boolean; version?: string }
  /**
   * What the host is. The panel shows it for own servers, which have no UpCloud record. Absent on
   * older agents. `ip` is the first non-loopback, non-Docker global IPv4, absent when there is none.
   */
  machine?: { hostname: string; os: string; cores: number; memoryBytes: number; ip?: string }
}

export type AgentStats = {
  cpu: { percent: number; cores: number }
  memory: { usedBytes: number; totalBytes: number }
  disk: { usedBytes: number; totalBytes: number }
  /** Public traffic sent so far this calendar month. */
  network: { outBytesMonth: number }
  /** Recent samples as percentages, oldest first (one per minute). */
  history: { cpu: number[]; memory: number[] }
}

export type ContainerState = 'running' | 'restarting' | 'exited' | 'paused' | 'created'

export type AgentPort = { host: number; container: number; protocol: 'tcp' | 'udp' }

export type AgentContainer = {
  id: string
  name: string
  image: string
  state: ContainerState
  /** Docker's own status line, for example "Up 3 hours". Display only. */
  status: string
  ports: AgentPort[]
  cpuPercent: number
  memoryBytes: number
  restartCount: number
  /** The catalogue app this container was installed from, if any. */
  app?: string
  /** The agent refuses stop, restart and remove for this container (Swarm-managed or listed in its config). */
  protected?: boolean
}

export type RunContainerInput = {
  image: string
  name?: string
  ports: { host: number; container: number }[]
  env: Record<string, string>
}

export type ContainerAction = 'start' | 'stop' | 'restart' | 'remove'

export type AppCategory = 'web' | 'database' | 'app' | 'tool'

export type AgentApp = {
  /** Stable id, for example "postgres". Also picks the logo in the UI. */
  id: string
  name: string
  description: string
  category: AppCategory
  installed: boolean
  /** The container that runs it, once installed. */
  containerName?: string
}

export type DomainTarget = { container: string; port: number }

export type DnsStatus = 'ok' | 'pending' | 'mismatch'
export type HttpsStatus = 'active' | 'pending' | 'failed'

export type AgentDomain = {
  domain: string
  target: DomainTarget
  dns: { status: DnsStatus; expectedIp: string; foundIps: string[] }
  https: { status: HttpsStatus; expiresAt?: string; error?: string }
}

export type FirewallProtocol = 'tcp' | 'udp'

export type FirewallRule = {
  id: string
  port: number
  protocol: FirewallProtocol
  /** "anywhere", an IPv4 address or an IPv4 CIDR range. */
  source: string
  label?: string
  /** Rules the platform needs (the agent's own port). They cannot be removed. */
  locked?: boolean
}

export type AgentFirewall = { defaultPolicy: 'deny'; rules: FirewallRule[] }

export type NewFirewallRule = { port: number; protocol: FirewallProtocol; source: string }

export type AgentErrorCode =
  | 'not_configured'
  | 'unreachable'
  | 'timeout'
  | 'unauthorized'
  | 'not_found'
  | 'invalid'
  | 'conflict'
  | 'docker_unavailable'
  | 'internal'

/** The agent operations the panel uses. Implemented by the HTTP client and by the mock. */
export interface AgentApi {
  /** `timeoutMs` shortens the wait, for callers that block a page on the answer. */
  health(opts?: { timeoutMs?: number }): Promise<AgentHealth>
  stats(): Promise<AgentStats>
  listContainers(): Promise<AgentContainer[]>
  runContainer(input: RunContainerInput): Promise<AgentContainer>
  containerAction(name: string, action: ContainerAction): Promise<void>
  containerLogs(name: string, tail: number): Promise<string[]>
  listApps(): Promise<AgentApp[]>
  installApp(id: string): Promise<AgentContainer>
  listDomains(): Promise<AgentDomain[]>
  addDomain(domain: string, target: DomainTarget): Promise<AgentDomain>
  checkDomain(domain: string): Promise<AgentDomain>
  removeDomain(domain: string): Promise<void>
  getFirewall(): Promise<AgentFirewall>
  addFirewallRule(rule: NewFirewallRule): Promise<FirewallRule>
  removeFirewallRule(id: string): Promise<void>
  /** Asks the agent to install this release; it answers once the binary is in place, then restarts. */
  update(release: { version: string; url: string; sha256: string }): Promise<void>
}

/** A failure talking to the agent, with a message that is safe to show the person. */
export class AgentError extends Error {
  readonly code: AgentErrorCode
  readonly status?: number
  constructor(code: AgentErrorCode, message: string, status?: number) {
    super(message)
    this.name = 'AgentError'
    this.code = code
    this.status = status
  }
}

/** Sent by the agent to the platform to enrol a new server. */
export type EnrolRequest = { token: string; certPem: string; version: string }
export type EnrolResponse = { serverUuid: string; publicKeys: string[]; relayUrl?: string }
