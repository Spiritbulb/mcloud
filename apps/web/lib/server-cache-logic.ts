// apps/web/lib/server-cache-logic.ts
// The cached copy of each cloud server's UpCloud details (servers.title/zone/plan/state/public_ipv4) and
// when it goes stale. Pure. Billing charges only servers whose cached state is 'started', so this copy
// is kept current by the reconcile job and refreshed by the list page when it is old.

/** The fields the database keeps for a cloud server. */
export type CachedServer = {
  upcloud_uuid: string
  title: string
  zone: string
  plan: string
  state: string
  public_ipv4: string | null
  synced_at: string | null
}

/** What UpCloud reports. The list call has no IP addresses; the detail call does. */
export type ReportedServer = {
  uuid: string
  title: string
  zone: string
  plan: string
  state: string
  ip_addresses?: { ip_address: { address: string; family: string; access: string }[] }
}

/** A row older than this is refreshed from UpCloud after the list page has answered. */
export const SERVER_CACHE_MAX_AGE_MS = 5 * 60_000

export function isStale(syncedAt: string | null, now: number, maxAgeMs = SERVER_CACHE_MAX_AGE_MS): boolean {
  if (!syncedAt) return true
  const t = Date.parse(syncedAt)
  return !Number.isFinite(t) || now - t > maxAgeMs
}

export function publicIpv4(s: Pick<ReportedServer, 'ip_addresses'>): string | null {
  return s.ip_addresses?.ip_address.find((ip) => ip.access === 'public' && ip.family === 'IPv4')?.address ?? null
}

/**
 * The update to write for one server UpCloud reported. The IP is written only when the report carries
 * addresses (a detail fetch), so a list-only refresh never wipes a stored IP.
 */
export type CachePatch = {
  title: string
  zone: string
  plan: string
  state: string
  synced_at: string
  updated_at: string
  public_ipv4?: string | null
}

export function cachePatch(s: ReportedServer, nowIso: string): CachePatch {
  const patch: CachePatch = {
    title: s.title,
    zone: s.zone,
    plan: s.plan,
    state: s.state,
    synced_at: nowIso,
    updated_at: nowIso,
  }
  if (s.ip_addresses) patch.public_ipv4 = publicIpv4(s)
  return patch
}

/**
 * Which cached rows the list page fetches from UpCloud before answering (never checked, so it has no
 * IP yet) and which it refreshes after answering (checked, but older than the limit).
 */
export function refreshSplit(rows: Pick<CachedServer, 'upcloud_uuid' | 'synced_at'>[], now = Date.now()): { now: string[]; later: string[] } {
  return {
    now: rows.filter((r) => !r.synced_at).map((r) => r.upcloud_uuid),
    later: rows.filter((r) => r.synced_at && isStale(r.synced_at, now)).map((r) => r.upcloud_uuid),
  }
}

/** The list row the servers table shows, from the cached copy. */
export type ServerListRow = {
  uuid: string
  title: string
  zone: string
  plan: string
  state: string
  ip: string | null
  /** A machine the person already runs: no UpCloud zone or plan; online or offline. */
  own?: boolean
}

export function listRowFromCache(r: CachedServer): ServerListRow {
  return { uuid: r.upcloud_uuid, title: r.title, zone: r.zone, plan: r.plan, state: r.state, ip: r.public_ipv4 }
}

/**
 * What the reconcile job writes after listing every VM: the full update for each row whose cached
 * title, zone, plan or state differ from UpCloud's, and just the "checked" stamp for the rest.
 * Rows UpCloud does not list are left to the reconcile plan (markGone and friends).
 */
export function cacheRefreshPlan(
  rows: Pick<CachedServer, 'upcloud_uuid' | 'title' | 'zone' | 'plan' | 'state'>[],
  vms: ReportedServer[],
): { changed: ReportedServer[]; unchanged: string[] } {
  const byUuid = new Map(vms.map((v) => [v.uuid, v]))
  const changed: ReportedServer[] = []
  const unchanged: string[] = []
  for (const r of rows) {
    const v = byUuid.get(r.upcloud_uuid)
    if (!v) continue
    // Only the list fields: without ip_addresses, cachePatch leaves the stored IP alone.
    const report: ReportedServer = { uuid: v.uuid, title: v.title, zone: v.zone, plan: v.plan, state: v.state }
    if (v.title !== r.title || v.zone !== r.zone || v.plan !== r.plan || v.state !== r.state) changed.push(report)
    else unchanged.push(r.upcloud_uuid)
  }
  return { changed, unchanged }
}
