// apps/web/lib/servers-db.ts
// Org-scoping layer on top of the servers table. UpCloud stays the source of truth for live state;
// the table keeps a copy of each cloud server's title, zone, plan, state and IP (server-cache-logic.ts)
// that pages read, the reconcile job keeps current, and billing relies on.
import { createClient } from '@mcloud/db/server'
import { cachePatch, type CachedServer, type ReportedServer } from './server-cache-logic'
import { isReverbUpcloud } from './reverb-mode'
import { ownServerOnline } from './own-server-logic'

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
  zone: string
  state: string
}

/** `online`: its agent checked in within the liveness window. */
export type OwnServerListRow = { uuid: string; title: string; online: boolean }

/**
 * The org's own servers on this deployment's backend, for the servers list. From the database
 * only: they have no UpCloud record, and they are never passed to UpCloud or syncServerCache.
 */
export async function listOrgOwnServers(orgId: string): Promise<OwnServerListRow[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('servers')
    .select('upcloud_uuid, title, agent_last_seen_at')
    .eq('org_id', orgId)
    .eq('backend', serverBackend())
    .eq('kind', 'own')
    .in('lifecycle', ['active', 'deleting'])
    .not('upcloud_uuid', 'is', null)
    .order('title')
  if (error) throw new Error(error.message)
  const now = Date.now()
  return (data ?? []).flatMap((s) => (s.upcloud_uuid ? [{ uuid: s.upcloud_uuid, title: s.title, online: ownServerOnline(s.agent_last_seen_at, now) }] : []))
}

/**
 * How many own servers an org has, across every backend: staging and production share the database,
 * so the per-org limit counts both.
 */
export async function countOrgOwnServers(orgId: string): Promise<number> {
  const supabase = await createClient()
  const { count, error } = await supabase
    .from('servers')
    .select('id', { count: 'exact', head: true })
    .eq('org_id', orgId)
    .eq('kind', 'own')
    .in('lifecycle', ['creating', 'active', 'deleting'])
  if (error) throw new Error(error.message)
  return count ?? 0
}

/** A server row by its UpCloud uuid, scoped to this deployment's backend. */
export async function getServerRow(upcloudUuid: string): Promise<ServerRow | null> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('servers')
    .select('id, org_id, title, plan, zone, state, upcloud_uuid, backend, kind, lifecycle, created_at, deleting_since')
    .eq('upcloud_uuid', upcloudUuid)
    .eq('backend', serverBackend())
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data as ServerRow | null
}

/**
 * A server's kind and title by its uuid, on any backend. Every UpCloud call is guarded by this: an
 * own server's uuid is not UpCloud's, whichever deployment it was enrolled with, so this is not
 * scoped to this deployment's backend the way getServerRow is.
 */
export async function getServerKind(upcloudUuid: string): Promise<{ kind: ServerKind; title: string } | null> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('servers')
    .select('kind, title')
    .eq('upcloud_uuid', upcloudUuid)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data ? { kind: data.kind as ServerKind, title: data.title } : null
}

/**
 * Removes an own server from mcloud: its enrolment tokens and its row, which holds the pinned
 * certificate, so its agent can no longer connect. Refuses any other kind of server. Nothing on the
 * machine is touched.
 */
export async function removeOwnServerRow(id: string): Promise<void> {
  const supabase = await createClient()
  const { error: enrolError } = await supabase.from('server_agent_enrolments').delete().eq('server_id', id)
  if (enrolError) throw new Error(enrolError.message)
  const { error } = await supabase.from('servers').delete().eq('id', id).eq('kind', 'own')
  if (error) throw new Error(error.message)
}

export async function listRowsForReconcile(backend: ServerBackend): Promise<ServerRow[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('servers')
    .select('id, org_id, title, plan, zone, state, upcloud_uuid, backend, kind, lifecycle, created_at, deleting_since')
    .eq('backend', backend)
    .eq('kind', 'cloud')
    .neq('lifecycle', 'gone')
  if (error) throw new Error(error.message)
  return (data ?? []) as ServerRow[]
}

/** Writes what UpCloud just reported for these servers into their cached copy. */
export async function syncServerCache(servers: ReportedServer[]) {
  if (servers.length === 0) return
  const supabase = await createClient()
  const nowIso = new Date().toISOString()
  await Promise.all(
    servers.map(async (s) => {
      const { error } = await supabase.from('servers').update(cachePatch(s, nowIso)).eq('upcloud_uuid', s.uuid)
      // Best effort: a page must not fail because its cache write did.
      if (error) console.error('[servers] cache write failed', s.uuid, error.message)
    }),
  )
}

/** Stamps these servers as checked against UpCloud now, without changing anything else. */
export async function markServersSynced(uuids: string[]): Promise<void> {
  if (uuids.length === 0) return
  const supabase = await createClient()
  const { error } = await supabase.from('servers').update({ synced_at: new Date().toISOString() }).in('upcloud_uuid', uuids)
  if (error) throw new Error(error.message)
}

/** The org's cloud servers on this deployment's backend, from the cached copy: no UpCloud call. */
export async function listOrgCloudServers(orgId: string): Promise<CachedServer[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('servers')
    .select('upcloud_uuid, title, zone, plan, state, public_ipv4, synced_at')
    .eq('org_id', orgId)
    .eq('backend', serverBackend())
    .eq('kind', 'cloud')
    .in('lifecycle', ['active', 'deleting'])
    .not('upcloud_uuid', 'is', null)
    .order('title')
  if (error) throw new Error(error.message)
  return (data ?? []).flatMap((s) => (s.upcloud_uuid ? [{ ...s, upcloud_uuid: s.upcloud_uuid }] : []))
}

/** Ids of the given servers that have a server_billing row. */
export async function billedServerIds(ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set()
  const supabase = await createClient()
  const { data, error } = await supabase.from('server_billing').select('server_id').in('server_id', ids)
  if (error) throw new Error(error.message)
  return new Set((data ?? []).map((b) => b.server_id))
}

/** `own`: state is 'started' while its agent checks in, else 'stopped' (shown as Online / Offline). */
export type SwitcherServer = { uuid: string; title: string; state: string; own?: boolean }

/** The org's servers on this deployment's backend, for the panel's server switcher. Cached fields only: no UpCloud call. */
export async function listOrgServersForSwitcher(orgId: string): Promise<SwitcherServer[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('servers')
    .select('upcloud_uuid, title, state, kind, agent_last_seen_at')
    .eq('org_id', orgId)
    .eq('backend', serverBackend())
    .in('lifecycle', ['active', 'deleting'])
    .not('upcloud_uuid', 'is', null)
    .order('title')
  if (error) throw error
  const now = Date.now()
  return (data ?? []).flatMap((s) => {
    if (!s.upcloud_uuid) return []
    if (s.kind !== 'own') return [{ uuid: s.upcloud_uuid, title: s.title, state: s.state }]
    return [{ uuid: s.upcloud_uuid, title: s.title, state: ownServerOnline(s.agent_last_seen_at, now) ? 'started' : 'stopped', own: true }]
  })
}
