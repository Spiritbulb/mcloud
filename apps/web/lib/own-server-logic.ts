// apps/web/lib/own-server-logic.ts
// Own servers (servers.kind = 'own') are machines the person already runs. They have no UpCloud
// record: their upcloud_uuid is a platform-generated id UpCloud has never seen, so the panel builds
// what it shows from the row and the agent's health answer instead. Pure.
import type { UpcloudServerDetail } from './upcloud'
import type { AgentHealth } from './server-agent/types'
import { SILENT_AFTER_MS } from './server-agent/heartbeat-logic'

/** An own server is online while its agent has checked in within the last 3 minutes. */
export function ownServerOnline(lastSeenAt: string | null, now: number): boolean {
  if (!lastSeenAt) return false
  const seen = Date.parse(lastSeenAt)
  return Number.isFinite(seen) && now - seen <= SILENT_AFTER_MS
}

/**
 * The UpCloud-shaped record the panel pages read, for an own server. Online reads as `started` and
 * offline as `stopped`; facts the agent did not report are '0' and the hostname falls back to the
 * row's title. memory_amount is MiB as a string, as UpCloud gives it.
 */
export function ownServerDetail(
  row: { upcloud_uuid: string; title: string },
  health: AgentHealth | null,
  online: boolean,
): UpcloudServerDetail {
  const m = health?.machine
  return {
    uuid: row.upcloud_uuid,
    title: row.title,
    hostname: m?.hostname || row.title,
    state: online ? 'started' : 'stopped',
    zone: 'own',
    plan: 'own',
    core_number: String(m?.cores ?? 0),
    memory_amount: String(m ? Math.round(m.memoryBytes / (1024 * 1024)) : 0),
    ip_addresses: m?.ip ? { ip_address: [{ address: m.ip, family: 'IPv4', access: 'public' }] } : undefined,
  }
}

/** There is no power to speak of: an own server is online while its agent checks in. */
export function ownStateLabel(state: string): 'Online' | 'Offline' {
  return state === 'started' ? 'Online' : 'Offline'
}

/** Why a name for a new own server is refused, or null. The name is trimmed first (callers store the trimmed value). */
export function ownServerTitleError(title: string): string | null {
  const t = String(title ?? '').trim()
  if (!t) return 'Give the server a name.'
  if (t.length > 64) return 'Keep the name under 64 characters.'
  if (/[\u0000-\u001f\u007f-\u009f]/.test(t)) return "The name can't contain control characters."
  return null
}
