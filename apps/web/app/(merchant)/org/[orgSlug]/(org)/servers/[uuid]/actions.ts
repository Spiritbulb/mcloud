'use server'
// apps/web/app/(merchant)/org/[orgSlug]/(org)/servers/[uuid]/actions.ts
// Everything the server panel changes. Each action goes through runPanelAction (session, org
// membership, server ownership, owner/admin for changes), re-validates what the browser sent (it
// is untrusted), then asks the server's agent to do it. actions-auth.test.ts pins this shape.
import { revalidatePath } from 'next/cache'
import { getSession } from '@mcloud/auth/server'
import { loadPanelContext } from '@/lib/server-panel-access'
import { getAgentApi, isPanelEnabled } from '@/lib/server-agent'
import { getServerDetail } from '@/lib/upcloud'
import {
  checkFirewallRule,
  normalizeDomain,
  parseEnvText,
  validateContainerName,
  validateDomain,
  validateRunInput,
} from '@/lib/server-agent/agent-logic'
import { AgentError, type AgentApi, type ContainerAction } from '@/lib/server-agent/types'
import { publicIpv4 } from '../new/new-server-logic'

export type ActionResult<T = null> = { ok: true; data: T } | { ok: false; error: string }

const CONTAINER_ACTIONS: readonly ContainerAction[] = ['start', 'stop', 'restart', 'remove']
/** App ids and firewall rule ids: short, plain, and safe inside a URL path. */
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/
const LOG_TAIL = 200

const fail = (error: string): ActionResult<never> => ({ ok: false, error })

async function runPanelAction<T>(
  orgSlug: string,
  uuid: string,
  level: 'view' | 'manage',
  fn: (api: AgentApi) => Promise<T>,
): Promise<ActionResult<T>> {
  const session = await getSession()
  if (!session?.user) return fail('Your session has ended. Sign in again.')
  const ctx = await loadPanelContext(String(orgSlug), String(uuid), session.user.id)
  if (!ctx) return fail('This server was not found.')
  if (level === 'manage' && !ctx.canManage) return fail('Only organization owners and admins can change servers.')
  if (!isPanelEnabled()) return fail('The server panel is not available yet.')
  try {
    const server = await getServerDetail(uuid)
    if (server.state !== 'started') return fail('Start the server first. It has to be running for this.')
    const api = await getAgentApi({ uuid, ip: publicIpv4(server) })
    const data = await fn(api)
    revalidatePath(`/org/${orgSlug}/servers/${uuid}`, 'layout')
    return { ok: true, data }
  } catch (e) {
    if (e instanceof AgentError) return fail(e.message)
    console.error('server panel action failed', e)
    return fail('Something went wrong on our side. Try again in a moment.')
  }
}

// ---- Containers ----

export async function containerAction(orgSlug: string, uuid: string, name: string, action: string): Promise<ActionResult> {
  const nameError = validateContainerName(String(name))
  if (nameError) return fail(nameError)
  if (!CONTAINER_ACTIONS.includes(action as ContainerAction)) return fail('That action is not available.')
  return runPanelAction(orgSlug, uuid, 'manage', async (api) => {
    await api.containerAction(String(name), action as ContainerAction)
    return null
  })
}

/** Logs can hold secrets, so they are for owners and admins, not every member. */
export async function fetchContainerLogs(orgSlug: string, uuid: string, name: string): Promise<ActionResult<string[]>> {
  const nameError = validateContainerName(String(name))
  if (nameError) return fail(nameError)
  return runPanelAction(orgSlug, uuid, 'manage', (api) => api.containerLogs(String(name), LOG_TAIL))
}

export type RunContainerForm = { image: string; name: string; hostPort: string; containerPort: string; envText: string }

export async function runContainer(orgSlug: string, uuid: string, form: RunContainerForm): Promise<ActionResult<{ name: string }>> {
  const env = parseEnvText(String(form?.envText ?? ''))
  if (env.error !== null) return fail(env.error)
  const containerPort = String(form?.containerPort ?? '').trim()
  const hostPort = String(form?.hostPort ?? '').trim() || containerPort
  const ports = containerPort ? [{ host: Number(hostPort), container: Number(containerPort) }] : []
  const input = { image: String(form?.image ?? '').trim(), name: String(form?.name ?? '').trim() || undefined, ports, env: env.env }
  const invalid = validateRunInput(input)
  if (invalid) return fail(invalid)
  return runPanelAction(orgSlug, uuid, 'manage', async (api) => ({ name: (await api.runContainer(input)).name }))
}

// ---- Apps ----

export async function installApp(orgSlug: string, uuid: string, id: string): Promise<ActionResult<{ name: string }>> {
  if (!SAFE_ID.test(String(id))) return fail('That app is not available.')
  return runPanelAction(orgSlug, uuid, 'manage', async (api) => ({ name: (await api.installApp(String(id))).name }))
}

// ---- Domains ----

export type AddDomainForm = { domain: string; container: string; port: string }

export async function addDomain(orgSlug: string, uuid: string, form: AddDomainForm): Promise<ActionResult> {
  const domain = normalizeDomain(String(form?.domain ?? ''))
  const domainError = validateDomain(domain)
  if (domainError) return fail(domainError)
  const containerError = validateContainerName(String(form?.container ?? ''))
  if (containerError) return fail('Choose which app should answer for this domain.')
  const port = Number(form?.port)
  if (!Number.isInteger(port) || port < 1 || port > 65535) return fail('Ports are numbers from 1 to 65535.')
  return runPanelAction(orgSlug, uuid, 'manage', async (api) => {
    await api.addDomain(domain, { container: String(form.container), port })
    return null
  })
}

export async function checkDomain(orgSlug: string, uuid: string, domain: string): Promise<ActionResult> {
  const d = normalizeDomain(String(domain))
  const domainError = validateDomain(d)
  if (domainError) return fail(domainError)
  return runPanelAction(orgSlug, uuid, 'manage', async (api) => {
    await api.checkDomain(d)
    return null
  })
}

export async function removeDomain(orgSlug: string, uuid: string, domain: string): Promise<ActionResult> {
  const d = normalizeDomain(String(domain))
  const domainError = validateDomain(d)
  if (domainError) return fail(domainError)
  return runPanelAction(orgSlug, uuid, 'manage', async (api) => {
    await api.removeDomain(d)
    return null
  })
}

// ---- Firewall ----

export type AddRuleForm = { port: string; protocol: string; source: string }

export async function addFirewallRule(orgSlug: string, uuid: string, form: AddRuleForm): Promise<ActionResult> {
  const checked = checkFirewallRule({ port: Number(form?.port), protocol: form?.protocol, source: form?.source })
  if (checked.error !== null) return fail(checked.error)
  const rule = checked.rule
  return runPanelAction(orgSlug, uuid, 'manage', async (api) => {
    await api.addFirewallRule(rule)
    return null
  })
}

export async function removeFirewallRule(orgSlug: string, uuid: string, id: string): Promise<ActionResult> {
  if (!SAFE_ID.test(String(id))) return fail('That rule was not found.')
  return runPanelAction(orgSlug, uuid, 'manage', async (api) => {
    await api.removeFirewallRule(String(id))
    return null
  })
}
