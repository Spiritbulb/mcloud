// apps/web/lib/server-agent/agent-api.ts
// The AgentApi over HTTP: one function per agent endpoint, nothing else. The endpoints and their
// shapes are the contract in docs/server-agent.md.
import { agentRequest, type AgentRequestContext, type AgentTarget } from './agent-transport'
import type {
  AgentApi,
  AgentApp,
  AgentContainer,
  AgentDomain,
  AgentFirewall,
  AgentHealth,
  AgentStats,
  ContainerAction,
  DomainTarget,
  FirewallRule,
  NewFirewallRule,
  RunContainerInput,
} from './types'

/** Pulling an image can take a while on a small server. */
const INSTALL_TIMEOUT_MS = 180_000
const RUN_TIMEOUT_MS = 180_000
/** The agent downloads the new binary (about 8 MB) before it answers. */
const UPDATE_TIMEOUT_MS = 120_000

const enc = encodeURIComponent

export function createAgentApi(target: AgentTarget, ctx: AgentRequestContext): AgentApi {
  const get = <T>(path: string) => agentRequest<T>(target, ctx, 'GET', path)
  const send = <T>(method: 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown, timeoutMs?: number) =>
    agentRequest<T>(target, ctx, method, path, { body, timeoutMs })

  return {
    health: (opts?: { timeoutMs?: number }) => agentRequest<AgentHealth>(target, ctx, 'GET', '/v1/health', { timeoutMs: opts?.timeoutMs }),
    stats: () => get<AgentStats>('/v1/stats'),

    listContainers: async () => (await get<{ containers: AgentContainer[] }>('/v1/containers')).containers,
    runContainer: async (input: RunContainerInput) => (await send<{ container: AgentContainer }>('POST', '/v1/containers', input, RUN_TIMEOUT_MS)).container,
    containerAction: async (name: string, action: ContainerAction) => {
      if (action === 'remove') await send('DELETE', `/v1/containers/${enc(name)}`)
      else await send('POST', `/v1/containers/${enc(name)}/${action}`)
    },
    containerLogs: async (name: string, tail: number) => (await get<{ lines: string[] }>(`/v1/containers/${enc(name)}/logs?tail=${Math.trunc(tail)}`)).lines,

    listApps: async () => (await get<{ apps: AgentApp[] }>('/v1/apps')).apps,
    installApp: async (id: string) => (await send<{ container: AgentContainer }>('POST', `/v1/apps/${enc(id)}/install`, undefined, INSTALL_TIMEOUT_MS)).container,

    listDomains: async () => (await get<{ domains: AgentDomain[] }>('/v1/domains')).domains,
    addDomain: async (domain: string, targetOf: DomainTarget) => (await send<{ domain: AgentDomain }>('POST', '/v1/domains', { domain, target: targetOf })).domain,
    checkDomain: async (domain: string) => (await send<{ domain: AgentDomain }>('POST', `/v1/domains/${enc(domain)}/check`)).domain,
    removeDomain: async (domain: string) => {
      await send('DELETE', `/v1/domains/${enc(domain)}`)
    },

    getFirewall: () => get<AgentFirewall>('/v1/firewall'),
    addFirewallRule: async (rule: NewFirewallRule) => (await send<{ rule: FirewallRule }>('POST', '/v1/firewall/rules', rule)).rule,
    removeFirewallRule: async (id: string) => {
      await send('DELETE', `/v1/firewall/rules/${enc(id)}`)
    },

    update: async (release) => {
      await send('POST', '/v1/update', { version: release.version, url: release.url, sha256: release.sha256 }, UPDATE_TIMEOUT_MS)
    },
  }
}
