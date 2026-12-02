// apps/web/lib/server-lifecycle.ts
// Creating and deleting servers so that nothing is ever half done: the database row exists before
// the VM does, and a delete always finishes (here or in the reconciler). Orchestration only: every
// side effect comes in through `deps`, so the order is tested without a database or UpCloud. The
// route wires the real ones (server-lifecycle-deps.ts).
import type { ServerBackend } from './servers-db'

/** The label that ties a VM to its row, so the reconciler can find a VM whose uuid was never saved. */
export const SERVER_ID_LABEL = 'mcloud-server-id'

export type UpcloudLabels = { label: { key: string; value: string }[] }

export function toUpcloudLabels(labels: Record<string, string>): UpcloudLabels {
  return { label: Object.entries(labels).map(([key, value]) => ({ key, value })) }
}

/** A VM's labels as a plain object; anything malformed is ignored. */
export function labelsOf(vm: { labels?: UpcloudLabels }): Record<string, string> {
  const out: Record<string, string> = {}
  for (const l of vm.labels?.label ?? []) {
    if (typeof l?.key === 'string' && typeof l?.value === 'string') out[l.key] = l.value
  }
  return out
}

export class ProvisionError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export type ProvisionInput = {
  orgId: string
  createdBy: string
  backend: ServerBackend
  server: { title: string; hostname: string; zone: string; plan: string; templateUuid: string; storageSize: number }
  /** Builds the cloud-init for the agent from a fresh token; null when the agent is not installed. */
  agentUserData: ((token: string) => string) | null
  /** Null for servers that are never billed (reverb). */
  billing: { hourlyRateCents: number } | null
}

export type CreatedVm = { uuid: string; state: string; title: string }

export type ProvisionDeps = {
  createIntentRow(input: { orgId: string; title: string; zone: string; plan: string; createdBy: string; backend: ServerBackend }): Promise<{ id: string }>
  newToken(): string
  hashToken(token: string): string
  createEnrolment(serverId: string, tokenHash: string, expiresAt: Date): Promise<void>
  createServer(input: ProvisionInput['server'] & { userData?: string; labels: Record<string, string> }): Promise<{ server: CreatedVm; privateKey: string }>
  attachUpcloudUuid(id: string, uuid: string, state: string): Promise<void>
  /** Seeds server_billing and takes the first hour up front. */
  seedBilling(serverId: string, hourlyRateCents: number): Promise<void>
  removeRow(id: string): Promise<void>
  log(message: string): void
}

const ENROL_TTL_MS = 24 * 60 * 60 * 1000

export async function provisionServer<V extends CreatedVm>(
  deps: Omit<ProvisionDeps, 'createServer'> & { createServer(i: Parameters<ProvisionDeps['createServer']>[0]): Promise<{ server: V; privateKey: string }> },
  input: ProvisionInput,
): Promise<{ server: V; privateKey: string }> {
  const { server } = input
  let row: { id: string }
  try {
    row = await deps.createIntentRow({ orgId: input.orgId, title: server.title, zone: server.zone, plan: server.plan, createdBy: input.createdBy, backend: input.backend })
  } catch (e) {
    deps.log(`[servers] could not record a new server: ${(e as Error).message}`)
    throw new ProvisionError(500, "Couldn't start creating the server. Nothing was charged; try again.")
  }

  let userData: string | undefined
  if (input.agentUserData) {
    const token = deps.newToken()
    try {
      await deps.createEnrolment(row.id, deps.hashToken(token), new Date(Date.now() + ENROL_TTL_MS))
    } catch (e) {
      deps.log(`[servers] could not record the agent enrolment for ${row.id}: ${(e as Error).message}`)
      await deps.removeRow(row.id).catch(() => {})
      throw new ProvisionError(500, "Couldn't start creating the server. Nothing was charged; try again.")
    }
    userData = input.agentUserData(token)
  }

  let created: { server: V; privateKey: string }
  try {
    created = await deps.createServer({ ...server, userData, labels: { [SERVER_ID_LABEL]: row.id } })
  } catch (e) {
    // The enrolment row goes with the server row (on delete cascade).
    await deps.removeRow(row.id).catch((err) => deps.log(`[servers] could not remove row ${row.id} after a failed create: ${(err as Error).message}`))
    throw new ProvisionError(502, e instanceof Error ? e.message : 'Failed to create server')
  }

  // From here the VM exists. Never fail the request: the private key is shown exactly once, and the
  // reconciler finishes whatever is left (it finds the VM by its label).
  try {
    await deps.attachUpcloudUuid(row.id, created.server.uuid, created.server.state)
  } catch (e) {
    deps.log(`[servers] VM ${created.server.uuid} created but row ${row.id} not updated (${(e as Error).message}); the reconciler will attach it`)
  }
  if (input.billing) {
    try {
      await deps.seedBilling(row.id, input.billing.hourlyRateCents)
    } catch (e) {
      deps.log(`[servers] billing not seeded for row ${row.id} (${(e as Error).message}); the reconciler will retry`)
    }
  }
  return created
}
