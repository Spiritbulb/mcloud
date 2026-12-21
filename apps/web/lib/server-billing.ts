// apps/web/lib/server-billing.ts
// Charges this deployment's running cloud servers for the time since their last window. Server-only.
// Replaced the bill-servers Edge Function (deleted 2026-12-22): the same rules, but scoped to this
// deployment's backend (staging and production share the database) and stopping servers through
// lib/upcloud.ts, which knows which UpCloud this deployment talks to.
//
// Each window is claimed before it is charged: the claim matches only while last_billed_at is still what
// was read, so overlapping runs or a retry never charge the same hours twice. Charges go through
// adjust_org_wallet, which locks the wallet row and refuses to go below zero.
import 'server-only'
import { createClient } from '@mcloud/db/server'
import { serverBackend } from './servers-db'
import { stopServer } from './upcloud'
import { windowCharge, type BillingRow } from './server-charge-logic'

export type BillingResult = { serverId: string; chargedCents: number; suspended: boolean; error?: string }

/** adjust_org_wallet raises P0001 when a debit would take the balance below zero. */
const INSUFFICIENT_FUNDS = 'P0001'

export async function billServers(now = Date.now()): Promise<{ backend: string; results: BillingResult[] }> {
  const supabase = await createClient()
  const backend = serverBackend()
  const { data, error } = await supabase
    .from('server_billing')
    .select('server_id, org_id, hourly_rate_cents, last_billed_at, servers!inner(upcloud_uuid, backend, state, lifecycle)')
    .is('suspended_at', null)
    .eq('servers.backend', backend)
    .eq('servers.state', 'started')
    // Billing stops when the person presses Delete (lifecycle 'deleting'), not when UpCloud confirms it.
    .eq('servers.lifecycle', 'active')
  if (error) throw new Error(error.message)

  const results: BillingResult[] = []
  for (const row of data ?? []) {
    const server = Array.isArray(row.servers) ? row.servers[0] : row.servers
    if (!server?.upcloud_uuid) continue
    const charge = windowCharge(row as BillingRow, now)
    if (!charge) continue
    results.push(await billOne(row as BillingRow, server.upcloud_uuid, charge, new Date(now).toISOString()))
  }
  return { backend, results }
}

async function billOne(
  row: BillingRow,
  upcloudUuid: string,
  { chargeCents, elapsedHours }: { chargeCents: number; elapsedHours: number },
  nowIso: string,
): Promise<BillingResult> {
  const supabase = await createClient()
  let claimed = false
  try {
    const { data: claim, error: claimErr } = await supabase
      .from('server_billing')
      .update({ last_billed_at: nowIso, updated_at: nowIso })
      .eq('server_id', row.server_id)
      .eq('last_billed_at', row.last_billed_at)
      .is('suspended_at', null)
      .select('server_id')
    if (claimErr) throw new Error(claimErr.message)
    if (!claim?.length) return { serverId: row.server_id, chargedCents: 0, suspended: false } // another run billed it
    claimed = true

    const { error: chargeErr } = await supabase.rpc('adjust_org_wallet', {
      p_org_id: row.org_id,
      p_amount_cents: -chargeCents,
      p_kind: 'hourly_charge',
      p_server_id: row.server_id,
      p_metadata: { elapsedHours },
    })
    if (!chargeErr) return { serverId: row.server_id, chargedCents: chargeCents, suspended: false }
    if (chargeErr.code !== INSUFFICIENT_FUNDS) throw new Error(chargeErr.message)
    // From here the window is spent: a partial charge may land, and a failed stop is retried by the
    // next run (which bills from now), so the window is never handed back.
    claimed = false

    // Not enough to cover the hours: take what is left (atomically too), then stop the server.
    const { data: wallet } = await supabase.from('org_wallets').select('balance_cents').eq('org_id', row.org_id).maybeSingle()
    const left = Number(wallet?.balance_cents ?? 0)
    let taken = 0
    if (left > 0) {
      const { error: partialErr } = await supabase.rpc('adjust_org_wallet', {
        p_org_id: row.org_id,
        p_amount_cents: -left,
        p_kind: 'hourly_charge',
        p_server_id: row.server_id,
        p_metadata: { partial: true, elapsedHours, fullChargeCents: chargeCents },
      })
      // The balance moved in between (another charge): take nothing rather than guess.
      if (!partialErr) taken = left
    }

    await stopServer(upcloudUuid)
    await supabase.from('servers').update({ state: 'stopped', updated_at: nowIso }).eq('id', row.server_id)
    await supabase.from('server_billing').update({ suspended_at: nowIso, updated_at: nowIso }).eq('server_id', row.server_id)
    return { serverId: row.server_id, chargedCents: taken, suspended: true }
  } catch (e) {
    // Nothing was charged for this window: hand it back so the next run bills these hours.
    if (claimed) {
      await supabase
        .from('server_billing')
        .update({ last_billed_at: row.last_billed_at })
        .eq('server_id', row.server_id)
        .eq('last_billed_at', nowIso)
    }
    return { serverId: row.server_id, chargedCents: 0, suspended: false, error: e instanceof Error ? e.message : 'Unknown error' }
  }
}
