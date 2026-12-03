// apps/web/lib/upcloud.ts
// Thin server-only client for the UpCloud API (v1.3). Auth via Bearer token
// from env. Never import this from a client component.

import { upcloudBase } from './reverb-mode'
import { withoutUserData } from './new-server-logic'
import { toUpcloudLabels } from './server-lifecycle'

export { isReverbUpcloud } from './reverb-mode'

function getToken() {
  const token = process.env.UPCLOUD_API_TOKEN
  if (!token) throw new Error('UPCLOUD_API_TOKEN is not set')
  return token
}

/** An UpCloud API refusal; `status` is the HTTP status (404 when the server no longer exists). */
export class UpcloudError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function upcloudFetch<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(`${upcloudBase()}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${getToken()}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...init?.headers,
    },
    // Zones/plans/templates rarely change — cache briefly. Servers list/create
    // should never be cached.
    cache: 'no-store',
  })

  const body = await res.json().catch(() => null)

  if (!res.ok) {
    const message =
      body?.error?.error_message ?? `UpCloud request failed (${res.status})`
    const code = body?.error?.error_code
    throw new UpcloudError(res.status, code ? `${code}: ${message}` : message)
  }

  return body as T
}

// ---- Types (only the fields we use) ----

export type UpcloudZone = {
  id: string
  description: string
  public: 'yes' | 'no'
}

export type UpcloudPlan = {
  name: string
  core_number: number
  memory_amount: number
  storage_size: number
  storage_tier: string
  public_traffic_out: number
  zones?: { zone: string[] }
}

export type UpcloudTemplate = {
  uuid: string
  title: string
  os: string
  type: string
  zone: string
  state: string
}

export type UpcloudServer = {
  uuid: string
  title: string
  hostname: string
  state: 'started' | 'stopped' | 'maintenance' | 'error'
  zone: string
  plan: string
  core_number: string
  memory_amount: string
  tags?: { tag: string[] }
  labels?: { label: { key: string; value: string }[] }
  ip_addresses?: { ip_address: { address: string; family: string; access: string }[] }
}

// ---- Reads ----

export async function listZones(): Promise<UpcloudZone[]> {
  const data = await upcloudFetch<{ zones: { zone: UpcloudZone[] } }>('/zone')
  return data.zones.zone.filter((z) => z.public === 'yes')
}

export async function listPlans(): Promise<UpcloudPlan[]> {
  const data = await upcloudFetch<{ plans: { plan: UpcloudPlan[] } }>('/plan')
  return data.plans.plan
}

// Public OS templates only (private/custom templates excluded for now).
export async function listTemplates(): Promise<UpcloudTemplate[]> {
  const data = await upcloudFetch<{
    storages: { storage: UpcloudTemplate[] }
  }>('/storage/template')
  return data.storages.storage
}

export async function listServers(): Promise<UpcloudServer[]> {
  const data = await upcloudFetch<{ servers: { server: UpcloudServer[] } }>(
    '/server',
  )
  return data.servers.server
}

export async function getServer(uuid: string) {
  const data = await upcloudFetch<{ server: UpcloudServer }>(
    `/server/${uuid}`,
  )
  return data.server
}

// ---- Create ----

// apps/web/lib/upcloud.ts — replace CreateServerInput + createServer

export type CreateServerInput = {
  title: string
  hostname: string
  zone: string
  plan: string
  templateUuid: string
  storageSize: number // GB, 10-1024
  userData?: string // cloud-init user_data, run once on first boot
  labels?: Record<string, string> // e.g. mcloud-server-id, so the reconciler can find the VM
}

export async function createServer(input: CreateServerInput) {
  const { generateServerKeypair } = await import('./ssh-keygen')
  const { publicKey, privateKey } = generateServerKeypair(input.hostname)

  const data = await upcloudFetch<{ server: UpcloudServer }>('/server', {
    method: 'POST',
    body: JSON.stringify({
      server: {
        title: input.title,
        hostname: input.hostname,
        zone: input.zone,
        plan: input.plan,
        metadata: 'yes', // required for cloud-init templates (Ubuntu 22.04+, Debian 12+, etc.)
        ...(input.userData ? { user_data: input.userData } : {}),
        ...(input.labels ? { labels: toUpcloudLabels(input.labels) } : {}),
        storage_devices: {
          storage_device: [
            {
              action: 'clone',
              storage: input.templateUuid,
              title: `${input.title} disk`,
              size: input.storageSize,
            },
          ],
        },
        networking: {
          interfaces: {
            interface: [
              { type: 'public', ip_addresses: { ip_address: [{ family: 'IPv4' }] } },
              { type: 'utility', ip_addresses: { ip_address: [{ family: 'IPv4' }] } },
            ],
          },
        },
        login_user: {
          username: 'root',
          ssh_keys: { ssh_key: [publicKey] },
        },
      },
    }),
  })

  // UpCloud may echo user_data back; it can hold the agent's enrolment token and this goes to the browser.
  return { server: withoutUserData(data.server), privateKey }
}

export type UpcloudServerDetail = UpcloudServer & {
  ip_addresses?: { ip_address: { address: string; family: string; access: string }[] }
}

export async function getServerDetail(uuid: string): Promise<UpcloudServerDetail> {
  const data = await upcloudFetch<{ server: UpcloudServerDetail }>(`/server/${uuid}`)
  return data.server
}

export async function startServer(uuid: string) {
  const data = await upcloudFetch<{ server: UpcloudServer }>(`/server/${uuid}/start`, {
    method: 'POST',
  })
  return data.server
}

export async function stopServer(uuid: string, hard = false) {
  const data = await upcloudFetch<{ server: UpcloudServer }>(`/server/${uuid}/stop`, {
    method: 'POST',
    body: JSON.stringify({
      stop_server: { stop_type: hard ? 'hard' : 'soft', timeout: 60 },
    }),
  })
  return data.server
}

export async function restartServer(uuid: string, hard = false) {
  const data = await upcloudFetch<{ server: UpcloudServer }>(`/server/${uuid}/restart`, {
    method: 'POST',
    body: JSON.stringify({
      restart_server: { stop_type: hard ? 'hard' : 'soft', timeout: 60 },
    }),
  })
  return data.server
}

export async function renameServer(uuid: string, title: string) {
  const data = await upcloudFetch<{ server: UpcloudServer }>(`/server/${uuid}`, {
    method: 'PUT',
    body: JSON.stringify({ server: { title } }),
  })
  return data.server
}

/** The server's UpCloud state, or null when UpCloud has no such server. */
export async function getServerState(uuid: string): Promise<string | null> {
  try {
    return (await getServerDetail(uuid)).state
  } catch (e) {
    if (e instanceof UpcloudError && e.status === 404) return null
    throw e
  }
}

// Server must be in `stopped` state before this succeeds (UpCloud requirement).
export async function deleteServer(uuid: string) {
  await upcloudFetch<void>(`/server/${uuid}?storages=1&backups=delete`, {
    method: 'DELETE',
  })
}