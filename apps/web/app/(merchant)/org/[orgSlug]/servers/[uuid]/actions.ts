'use server'
// apps/web/app/(merchant)/org/[orgSlug]/servers/[uuid]/actions.ts
// Everything the server page changes. Each action goes through runServerAction (session, org
// membership, server ownership, owner/admin for changes) and re-validates what the browser sent (it
// is untrusted). Actions that talk to the server's agent use runPanelAction, which adds the agent on
// top. actions-auth.test.ts pins this shape.
import { revalidatePath } from 'next/cache'
import { getSession } from '@mcloud/auth/server'
import { loadPanelContext } from '@/lib/server-panel-access'
import { hasFeature } from '@mcloud/agent-protocol/features'
import { disconnectAgent, getAgentApi, getPanelAvailability } from '@/lib/server-agent'
import { rememberedFeature, rememberHealth } from '@/lib/server-agent/feature-memory'
import { getServerKind, getServerRow, removeOwnServerRow, syncServerCache } from '@/lib/servers-db'
import { deleteServerNow } from '@/lib/server-lifecycle-deps'
import { AGENT_RELEASE, agentInstallConfig } from '@/lib/server-agent/agent-cloud-init'
import { updateToOffer } from '@/lib/server-agent/update-logic'
import { issueEnrolment } from '@/lib/server-agent/enrolment-db'
import { reinstallCommand } from '@/lib/server-agent/install-script'
import { getServerDetail, restartServer, startServer, stopServer } from '@/lib/upcloud'
import {
  checkFirewallRule,
  normalizeDomain,
  parseEnvText,
  validateContainerName,
  validateDomain,
  validateRunInput,
} from '@/lib/server-agent/agent-logic'
import { AgentError, type AgentApi, type AgentFeature, type ContainerAction } from '@/lib/server-agent/types'

export type ActionResult<T = null> = { ok: true; data: T } | { ok: false; error: string }

const CONTAINER_ACTIONS: readonly ContainerAction[] = ['start', 'stop', 'restart', 'remove']
const POWER_ACTIONS = ['start', 'stop', 'restart'] as const
/** App ids and firewall rule ids: short, plain, and safe inside a URL path. */
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/
const LOG_TAIL = 200

const fail = (error: string): ActionResult<never> => ({ ok: false, error })

/** A failure whose message is written for the person and safe to show them. */
class ShownError extends Error {}

/** Own servers have no UpCloud record (their uuid is not UpCloud's), so nothing here may send one there. */
async function isOwnServer(uuid: string): Promise<boolean> {
  return (await getServerKind(String(uuid)))?.kind === 'own'
}

async function runServerAction<T>(
  orgSlug: string,
  uuid: string,
  level: 'view' | 'manage',
  fn: () => Promise<T>,
): Promise<ActionResult<T>> {
  const session = await getSession()
  if (!session?.user) return fail('Your session has ended. Sign in again.')
  const ctx = await loadPanelContext(String(orgSlug), String(uuid), session.user.id)
  if (!ctx) return fail('This server was not found.')
  if (level === 'manage' && !ctx.canManage) return fail('Only organization owners and admins can change servers.')
  try {
    const data = await fn()
    revalidatePath(`/org/${orgSlug}/servers/${uuid}`, 'layout')
    return { ok: true, data }
  } catch (e) {
    if (e instanceof AgentError || e instanceof ShownError) return fail(e.message)
    console.error('server action failed', e)
    return fail('Something went wrong on our side. Try again in a moment.')
  }
}

/**
 * runServerAction, plus the agent: only while the panel is on, the server is running and the agent
 * reports the feature the action needs (it must never be sent a call it has no endpoint for).
 */
async function runPanelAction<T>(
  orgSlug: string,
  uuid: string,
  level: 'view' | 'manage',
  feature: AgentFeature,
  fn: (api: AgentApi) => Promise<T>,
): Promise<ActionResult<T>> {
  return runServerAction(orgSlug, uuid, level, async () => {
    if ((await getPanelAvailability(uuid)) !== 'on') throw new ShownError('The server panel is not available for this server.')
    // An own server is running whenever its agent answers; the health check below finds out.
    if (!(await isOwnServer(uuid))) {
      const server = await getServerDetail(uuid)
      if (server.state !== 'started') throw new ShownError('Start the server first. It has to be running for this.')
    }
    const api = await getAgentApi({ uuid })
    // The page that sent this action asked the agent for its health moments ago; asking again
    // would be one more trip through the relay before every change.
    if (!rememberedFeature(uuid, feature)) {
      const health = await api.health()
      rememberHealth(uuid, health)
      if (!hasFeature(health, feature)) throw new ShownError("This server's panel agent can't do that yet.")
    }
    return fn(api)
  })
}

// ---- Power (UpCloud, not the agent) ----

export async function powerAction(orgSlug: string, uuid: string, action: string): Promise<ActionResult> {
  if (!POWER_ACTIONS.includes(action as (typeof POWER_ACTIONS)[number])) return fail('That action is not available.')
  return runServerAction(orgSlug, uuid, 'manage', async () => {
    if (await isOwnServer(uuid)) throw new ShownError("Your own servers can't be started or stopped from mcloud.")
    let server
    try {
      server = action === 'start' ? await startServer(uuid) : action === 'stop' ? await stopServer(uuid) : await restartServer(uuid)
    } catch (e) {
      // UpCloud refuses while the server is already changing state; its own message is not for customers.
      console.error('server power action failed', e)
      throw new ShownError('The server could not do that right now. Refresh the page and try again.')
    }
    await syncServerCache([server])
    return null
  })
}

// ---- Containers ----

/**
 * Deletes the server: stops it if needed, deletes the VM and its disk, removes it from the org.
 * `confirmTitle` must be the server's name, typed by the person. Billing stops at once.
 */
export async function deleteServerAction(
  orgSlug: string,
  uuid: string,
  confirmTitle: string,
): Promise<ActionResult<{ status: 'deleted' | 'deleting' }>> {
  return runServerAction(orgSlug, uuid, 'manage', async () => {
    const row = await getServerRow(String(uuid))
    if (!row?.upcloud_uuid) throw new ShownError('This server was not found.')
    if (row.kind === 'own' || (await isOwnServer(uuid))) throw new ShownError('Remove it from Settings instead.')
    if (String(confirmTitle).trim() !== row.title) throw new ShownError("The name you typed doesn't match this server's name.")
    try {
      return { status: await deleteServerNow({ id: row.id, upcloudUuid: row.upcloud_uuid }) }
    } catch (e) {
      console.error('[servers] delete failed', uuid, e)
      throw new ShownError("Couldn't delete the server just now. Try again in a minute.")
    }
  })
}

/**
 * Removes an own server from mcloud: forgets its row (and with it the pinned certificate) and its
 * enrolment tokens, so its agent stops connecting. Nothing on the machine is deleted and UpCloud is
 * never called. `confirmTitle` must be the server's name, typed by the person.
 */
export async function removeOwnServerAction(orgSlug: string, uuid: string, confirmTitle: string): Promise<ActionResult> {
  return runServerAction(orgSlug, uuid, 'manage', async () => {
    const row = await getServerRow(String(uuid))
    if (!row) throw new ShownError('This server was not found.')
    if (row.kind !== 'own') throw new ShownError('Only servers you added yourself can be removed from mcloud. Delete this one instead.')
    if (String(confirmTitle).trim() !== row.title) throw new ShownError("The name you typed doesn't match this server's name.")
    await removeOwnServerRow(row.id)
    // After the row is gone, so the agent's reconnect is answered 410 removed. Never fails the removal.
    await disconnectAgent(row.upcloud_uuid ?? String(uuid))
    revalidatePath(`/org/${orgSlug}/servers`)
    return null
  })
}

/**
 * Mints a fresh enrolment token and returns the one-line command that reinstalls the panel agent
 * over SSH. Works on a server whose agent never connected and on one whose agent went quiet: the
 * agent enrols again and the platform pins its new certificate. The token is single use, 24 hours.
 */
export async function reinstallAgentAction(
  orgSlug: string,
  uuid: string,
): Promise<ActionResult<{ command: string; expiresAt: string; sudo: boolean }>> {
  return runServerAction(orgSlug, uuid, 'manage', async () => {
    const install = agentInstallConfig(process.env)
    if (!install) throw new ShownError("The panel agent can't be installed from this platform yet.")
    const row = await getServerRow(String(uuid))
    if (!row) throw new ShownError('This server was not found.')
    const session = await getSession()
    const { token, expiresAt } = await issueEnrolment(row.id, session?.user.id ?? null)
    // Someone's own machine: they usually log in as a normal user. Our servers log in as root.
    const sudo = row.kind === 'own'
    return { command: reinstallCommand(install.platformUrl, token, { sudo }), expiresAt: expiresAt.toISOString(), sudo }
  })
}

/** Installs the pinned agent release on this server (signed POST /v1/update); the agent restarts. */
export async function updateAgentAction(orgSlug: string, uuid: string): Promise<ActionResult<{ version: string }>> {
  return runPanelAction(orgSlug, uuid, 'manage', 'update', async (api) => {
    const release = updateToOffer(await api.health(), AGENT_RELEASE)
    if (!release) throw new ShownError('This agent is already up to date.')
    await api.update(release)
    return { version: release.version }
  })
}

export async function containerAction(orgSlug: string, uuid: string, name: string, action: string): Promise<ActionResult> {
  const nameError = validateContainerName(String(name))
  if (nameError) return fail(nameError)
  if (!CONTAINER_ACTIONS.includes(action as ContainerAction)) return fail('That action is not available.')
  return runPanelAction(orgSlug, uuid, 'manage', 'containers', async (api) => {
    await api.containerAction(String(name), action as ContainerAction)
    return null
  })
}

/** Logs can hold secrets, so they are for owners and admins, not every member. */
export async function fetchContainerLogs(orgSlug: string, uuid: string, name: string): Promise<ActionResult<string[]>> {
  const nameError = validateContainerName(String(name))
  if (nameError) return fail(nameError)
  return runPanelAction(orgSlug, uuid, 'manage', 'containers', (api) => api.containerLogs(String(name), LOG_TAIL))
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
  return runPanelAction(orgSlug, uuid, 'manage', 'containers', async (api) => ({ name: (await api.runContainer(input)).name }))
}

// ---- Apps ----

export async function installApp(orgSlug: string, uuid: string, id: string): Promise<ActionResult<{ name: string }>> {
  if (!SAFE_ID.test(String(id))) return fail('That app is not available.')
  return runPanelAction(orgSlug, uuid, 'manage', 'apps', async (api) => ({ name: (await api.installApp(String(id))).name }))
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
  return runPanelAction(orgSlug, uuid, 'manage', 'domains', async (api) => {
    await api.addDomain(domain, { container: String(form.container), port })
    return null
  })
}

export async function checkDomain(orgSlug: string, uuid: string, domain: string): Promise<ActionResult> {
  const d = normalizeDomain(String(domain))
  const domainError = validateDomain(d)
  if (domainError) return fail(domainError)
  return runPanelAction(orgSlug, uuid, 'manage', 'domains', async (api) => {
    await api.checkDomain(d)
    return null
  })
}

export async function removeDomain(orgSlug: string, uuid: string, domain: string): Promise<ActionResult> {
  const d = normalizeDomain(String(domain))
  const domainError = validateDomain(d)
  if (domainError) return fail(domainError)
  return runPanelAction(orgSlug, uuid, 'manage', 'domains', async (api) => {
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
  return runPanelAction(orgSlug, uuid, 'manage', 'firewall', async (api) => {
    await api.addFirewallRule(rule)
    return null
  })
}

export async function removeFirewallRule(orgSlug: string, uuid: string, id: string): Promise<ActionResult> {
  if (!SAFE_ID.test(String(id))) return fail('That rule was not found.')
  return runPanelAction(orgSlug, uuid, 'manage', 'firewall', async (api) => {
    await api.removeFirewallRule(String(id))
    return null
  })
}
