// apps/web/lib/server-agent/enrolment-db.ts
// Database half of agent enrolment. Server-only: it uses the service-role client, so callers
// must already have decided the request is allowed (the enrol route matches a token hash).
import 'server-only'
import { createClient } from '@mcloud/db/server'
import type { ServerBackend } from '@/lib/servers-db'
import { hashEnrolToken, newEnrolToken } from './enrolment-logic'

/** `createdBy` is the person who asked for a reinstall; null for the token minted at create. */
export async function createEnrolment(serverId: string, tokenHash: string, expiresAt: Date, createdBy: string | null = null): Promise<void> {
  const supabase = await createClient()
  const { error } = await supabase
    .from('server_agent_enrolments')
    .insert({ server_id: serverId, token_hash: tokenHash, expires_at: expiresAt.toISOString(), created_by: createdBy })
  if (error) throw new Error('Could not record the agent enrolment.')
}

/** Voids every unused token for this server (a new reinstall command replaces the old ones). */
export async function expireUnusedEnrolments(serverId: string): Promise<void> {
  const supabase = await createClient()
  const { error } = await supabase
    .from('server_agent_enrolments')
    .update({ expires_at: new Date().toISOString() })
    .eq('server_id', serverId)
    .is('used_at', null)
  if (error) throw new Error('Could not replace the old enrolment tokens.')
}

/**
 * Mints a one-time enrolment token for a server (valid 24 hours), voiding any unused earlier ones, and
 * stores only its hash. The plain token is returned once for the install command and is never kept.
 */
export async function issueEnrolment(serverId: string, createdBy: string | null): Promise<{ token: string; expiresAt: Date }> {
  const token = newEnrolToken()
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000)
  await expireUnusedEnrolments(serverId)
  await createEnrolment(serverId, hashEnrolToken(token), expiresAt, createdBy)
  return { token, expiresAt }
}

/** Consumes the token and saves the certificate in one step. `null` when nothing matched. */
export async function enrolServerAgent(tokenHash: string, certPem: string, version: string): Promise<string | null> {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('enrol_server_agent', {
    p_token_hash: tokenHash,
    p_cert_pem: certPem,
    p_version: version,
  })
  if (error) throw new Error('Could not complete the agent enrolment.')
  return data ?? null
}

export async function getAgentRecord(
  upcloudUuid: string,
): Promise<{ certPem: string | null; enrolledAt: string | null; pendingUntil: string | null; lastSeenAt: string | null; version: string | null }> {
  const supabase = await createClient()
  const { data: server } = await supabase
    .from('servers')
    .select('id, agent_cert_pem, agent_enrolled_at, agent_last_seen_at, agent_version')
    .eq('upcloud_uuid', upcloudUuid)
    .maybeSingle()
  if (!server) return { certPem: null, enrolledAt: null, pendingUntil: null, lastSeenAt: null, version: null }
  const { data: pending } = await supabase
    .from('server_agent_enrolments')
    .select('expires_at')
    .eq('server_id', server.id)
    .is('used_at', null)
    .order('expires_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  return {
    certPem: server.agent_cert_pem,
    enrolledAt: server.agent_enrolled_at,
    pendingUntil: pending?.expires_at ?? null,
    lastSeenAt: server.agent_last_seen_at,
    version: server.agent_version,
  }
}

/** The pinned certificate of an enrolled agent on this deployment's backend, for checking its heartbeat. */
export async function agentCertFor(upcloudUuid: string, backend: string): Promise<string | null> {
  const supabase = await createClient()
  const { data } = await supabase
    .from('servers')
    .select('agent_cert_pem')
    .eq('upcloud_uuid', upcloudUuid)
    .eq('backend', backend)
    .maybeSingle()
  return data?.agent_cert_pem ?? null
}

export async function recordHeartbeat(upcloudUuid: string, version: string): Promise<void> {
  const supabase = await createClient()
  const { error } = await supabase
    .from('servers')
    .update({ agent_last_seen_at: new Date().toISOString(), agent_version: version })
    .eq('upcloud_uuid', upcloudUuid)
  if (error) throw new Error('Could not record the heartbeat.')
}

/**
 * What the relay needs to check an agent's signature: the pinned certificate, or why there is none.
 * `removed` is no row on this backend or a server that is gone; the relay turns it into 410.
 */
export async function relayCertFor(
  upcloudUuid: string,
  backend: ServerBackend,
): Promise<{ status: 'ok'; certPem: string } | { status: 'removed' } | { status: 'not_enrolled' }> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('servers')
    .select('agent_cert_pem, lifecycle')
    .eq('upcloud_uuid', upcloudUuid)
    .eq('backend', backend)
    .maybeSingle()
  if (error) throw new Error('Could not read the agent certificate.')
  if (!data || data.lifecycle === 'gone') return { status: 'removed' }
  if (!data.agent_cert_pem) return { status: 'not_enrolled' }
  return { status: 'ok', certPem: data.agent_cert_pem }
}
