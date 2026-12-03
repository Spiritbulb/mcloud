// apps/web/lib/servers-db.ts
// Org-scoping layer on top of the servers table. UpCloud stays the source of
// truth for live state — this just tracks which UpCloud UUIDs belong to
// which org, and caches basics for display.
import { createClient } from '@mcloud/db/server'
import type { UpcloudServer } from './upcloud'
import { isReverbUpcloud } from './reverb-mode'

export type ServerBackend = 'upcloud' | 'reverb'
export type ServerKind = 'cloud' | 'own'
export type ServerLifecycle = 'creating' | 'active' | 'deleting' | 'gone'

/**
 * Which "UpCloud" this deployment talks to. Staging and production share the database, so every
 * lifecycle step and the reconciler act only on rows of this backend.
 */
export function serverBackend(): ServerBackend {
  return isReverbUpcloud() ? 'reverb' : 'upcloud'
}

export async function getOrgRole(orgId: string, userId: string) {
  const supabase = await createClient()
  const { data } = await supabase
    .from('org_members')
    .select('role')
    .eq('org_id', orgId)
    .eq('user_id', userId)
    .maybeSingle()
  return data?.role ?? null
}

export async function listOrgServerUuids(orgId: string) {
  const supabase = await createClient()
  const { data } = await supabase
    .from('servers')
    .select('upcloud_uuid')
    .eq('org_id', orgId)
    .in('lifecycle', ['active', 'deleting'])
    .not('upcloud_uuid', 'is', null)
  return (data ?? []).flatMap((s) => (s.upcloud_uuid ? [s.upcloud_uuid] : []))
}

/** The row written before the VM exists, so a VM can never be created without one. */
export async function createIntentRow(input: {
  orgId: string
  title: string
  zone: string
  plan: string
  createdBy: string
  backend: ServerBackend
}): Promise<{ id: string }> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('servers')
    .insert({
      org_id: input.orgId,
      title: input.title,
      zone: input.zone,
      plan: input.plan,
      created_by: input.createdBy,
      backend: input.backend,
      lifecycle: 'creating',
      state: 'maintenance',
    })
    .select('id')
    .single()
  if (error || !data) throw new Error(error?.message ?? 'Could not record the server.')
  return { id: data.id }
}

/** A server the user already runs: no VM, so upcloud_uuid is just a unique id for the panel's URLs. */
export async function createOwnServerRow(input: {
  orgId: string
  title: string
  createdBy: string
  backend: ServerBackend
}): Promise<{ id: string; uuid: string }> {
  const supabase = await createClient()
  const uuid = crypto.randomUUID()
  const { data, error } = await supabase
    .from('servers')
    .insert({
      org_id: input.orgId,
      title: input.title,
      zone: 'own',
      plan: 'own',
      created_by: input.createdBy,
      backend: input.backend,
      kind: 'own',
      lifecycle: 'active',
      state: 'started',
      upcloud_uuid: uuid,
    })
    .select('id')
    .single()
  if (error || !data) throw new Error(error?.message ?? 'Could not record the server.')
  return { id: data.id, uuid }
}

export async function attachUpcloudUuid(id: string, uuid: string, state: string): Promise<void> {
  const supabase = await createClient()
  const { error } = await supabase
    .from('servers')
    .update({ upcloud_uuid: uuid, state, lifecycle: 'active', updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) throw new Error(error.message)
}

export async function setLifecycle(id: string, lifecycle: ServerLifecycle, lifecycleError: string | null = null): Promise<void> {
  const supabase = await createClient()
  const now = new Date().toISOString()
  const { error } = await supabase
    .from('servers')
    .update({
      lifecycle,
      lifecycle_error: lifecycleError,
      updated_at: now,
      ...(lifecycle === 'deleting' ? { deleting_since: now } : {}),
    })
    .eq('id', id)
  if (error) throw new Error(error.message)
}

export async function removeServerRow(id: string): Promise<void> {
  const supabase = await createClient()
  const { error } = await supabase.from('servers').delete().eq('id', id)
  if (error) throw new Error(error.message)
}

export type ServerRow = {
  id: string
  org_id: string
  title: string
  plan: string
  upcloud_uuid: string | null
  backend: string
  kind: ServerKind
  lifecycle: string
  created_at: string
  deleting_since: string | null
}

/** A server row by its UpCloud uuid, scoped to this deployment's backend. */
export async function getServerRow(upcloudUuid: string): Promise<ServerRow | null> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('servers')
    .select('id, org_id, title, plan, upcloud_uuid, backend, kind, lifecycle, created_at, deleting_since')
    .eq('upcloud_uuid', upcloudUuid)
    .eq('backend', serverBackend())
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data as ServerRow | null
}

export async function listRowsForReconcile(backend: ServerBackend): Promise<ServerRow[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('servers')
    .select('id, org_id, title, plan, upcloud_uuid, backend, kind, lifecycle, created_at, deleting_since')
    .eq('backend', backend)
    .eq('kind', 'cloud')
    .neq('lifecycle', 'gone')
  if (error) throw new Error(error.message)
  return (data ?? []) as ServerRow[]
}

export async function syncServerCache(servers: UpcloudServer[]) {
  if (servers.length === 0) return
  const supabase = await createClient()
  // Fire-and-forget-ish: update cached columns for each server we just
  // fetched live. Cheap upserts by upcloud_uuid, best-effort (list page
  // shouldn't fail just because a cache write hiccups).
  await Promise.all(
    servers.map((s) =>
      supabase
        .from('servers')
        .update({ title: s.title, zone: s.zone, plan: s.plan, state: s.state, updated_at: new Date().toISOString() })
        .eq('upcloud_uuid', s.uuid),
    ),
  )
}

/** Ids of the given servers that have a server_billing row. */
export async function billedServerIds(ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set()
  const supabase = await createClient()
  const { data, error } = await supabase.from('server_billing').select('server_id').in('server_id', ids)
  if (error) throw new Error(error.message)
  return new Set((data ?? []).map((b) => b.server_id))
}

export type SwitcherServer = { uuid: string; title: string; state: string }

/** The org's servers on this deployment's backend, for the panel's server switcher. Cached fields only: no UpCloud call. */
export async function listOrgServersForSwitcher(orgId: string): Promise<SwitcherServer[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('servers')
    .select('upcloud_uuid, title, state')
    .eq('org_id', orgId)
    .eq('backend', serverBackend())
    .in('lifecycle', ['active', 'deleting'])
    .not('upcloud_uuid', 'is', null)
    .order('title')
  if (error) throw error
  return (data ?? []).flatMap((s) => (s.upcloud_uuid ? [{ uuid: s.upcloud_uuid, title: s.title, state: s.state }] : []))
}
