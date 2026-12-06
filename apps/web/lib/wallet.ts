// apps/web/lib/wallet-db.ts
// Org credit wallet, ledger, and per-server hourly billing state. Mirrors
// servers-db.ts: plain async functions, @mcloud/db/server client, org-scoped,
// throw on hard DB errors. Balances are stored in KES cents (integers) to
// avoid float drift across many hourly charges.
import { createClient } from '@mcloud/db/server'

export { MIN_TOPUP_KES, MIN_TOPUP_CENTS, kesToCents, centsToKes, hourlyRateCentsForMonthlyKes } from './wallet-math'

export async function getWalletBalanceCents(orgId: string): Promise<number> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('org_wallets')
    .select('balance_cents')
    .eq('org_id', orgId)
    .maybeSingle()

  if (error) throw new Error(error.message)
  return data?.balance_cents ?? 0
}

type LedgerKind = 'topup' | 'hourly_charge' | 'refund' | 'adjustment'
type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

/**
 * Atomically adjusts an org's wallet balance and writes a ledger entry, via
 * the adjust_org_wallet() Postgres function — locks the wallet row so a
 * topup landing at the same moment as an hourly charge can't race.
 * Positive amountCents credits, negative debits. Throws if a debit would
 * take the balance below zero.
 */
export async function adjustWallet(input: {
  orgId: string
  amountCents: number
  kind: LedgerKind
  serverId?: string
  reference?: string
  metadata?: Record<string, unknown>
}): Promise<number> {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('adjust_org_wallet', {
    p_org_id: input.orgId,
    p_amount_cents: input.amountCents,
    p_kind: input.kind,
    p_server_id: input.serverId ?? undefined,
    p_reference: input.reference ?? undefined,
    p_metadata: (input.metadata ?? {}) as Json,
  })

  if (error) throw new Error(error.message)
  return data as number
}

export async function canAffordHourlyRate(
  orgId: string,
  hourlyRateCents: number,
): Promise<{ ok: boolean; balanceCents: number }> {
  const balanceCents = await getWalletBalanceCents(orgId)
  return { ok: balanceCents >= hourlyRateCents, balanceCents }
}

// ── Top-ups ──────────────────────────────────────────────────────────────

export async function createPendingTopup(input: {
  orgId: string
  requestedBy: string
  amountCents: number
  phone: string
}) {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('wallet_topups')
    .insert({
      org_id: input.orgId,
      requested_by: input.requestedBy,
      amount_cents: input.amountCents,
      phone: input.phone,
      status: 'pending',
    })
    .select('id')
    .single()

  if (error) throw new Error(error.message)
  return data
}

export async function attachPalplussTransaction(topupId: string, transactionId: string) {
  const supabase = await createClient()
  const { error } = await supabase
    .from('wallet_topups')
    .update({ palpluss_transaction_id: transactionId })
    .eq('id', topupId)

  if (error) throw new Error(error.message)
}

export async function markTopupFailed(topupId: string, resultDesc: string) {
  const supabase = await createClient()
  await supabase.from('wallet_topups').update({ status: 'failed', result_desc: resultDesc }).eq('id', topupId)
}

export async function getTopupByPalplussTransactionId(transactionId: string) {
  const supabase = await createClient()
  const { data } = await supabase
    .from('wallet_topups')
    .select('id, org_id, status, requested_by, amount_cents')
    .eq('palpluss_transaction_id', transactionId)
    .maybeSingle()
  return data
}

/**
 * Claim a pending top-up as successful. Returns true only for the caller whose update moved it
 * out of pending, so duplicate webhook deliveries cannot both credit (see topup-settlement.ts).
 */
export async function claimSuccessfulTopup(
  topupId: string,
  fields: { mpesaReceipt?: string | null; resultDesc?: string | null },
): Promise<boolean> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('wallet_topups')
    .update({
      status: 'success',
      mpesa_receipt: fields.mpesaReceipt ?? null,
      result_desc: fields.resultDesc ?? null,
    })
    .eq('id', topupId)
    .eq('status', 'pending')
    .select('id')
  if (error) throw new Error(error.message)
  return (data?.length ?? 0) > 0
}

/** Hand a claimed top-up back to pending after its credit failed, so a retry can credit it. */
export async function releaseTopupClaim(topupId: string): Promise<void> {
  const supabase = await createClient()
  const { error } = await supabase
    .from('wallet_topups')
    .update({ status: 'pending' })
    .eq('id', topupId)
    .eq('status', 'success')
  if (error) console.error('[wallet] could not release top-up claim', topupId, error.message)
}

export async function resolveTopup(
  topupId: string,
  status: 'success' | 'failed' | 'cancelled' | 'expired',
  fields: { mpesaReceipt?: string | null; resultDesc?: string | null },
) {
  const supabase = await createClient()
  const { error } = await supabase
    .from('wallet_topups')
    .update({
      status,
      mpesa_receipt: fields.mpesaReceipt ?? null,
      result_desc: fields.resultDesc ?? null,
    })
    .eq('id', topupId)

  if (error) throw new Error(error.message)
}

// ── Per-server billing state ────────────────────────────────────────────

export async function seedServerBilling(input: { serverId: string; orgId: string; hourlyRateCents: number }) {
  const supabase = await createClient()
  const { error } = await supabase.from('server_billing').insert({
    server_id: input.serverId,
    org_id: input.orgId,
    hourly_rate_cents: input.hourlyRateCents,
    last_billed_at: new Date().toISOString(),
  })

  if (error) throw new Error(error.message)
}

export async function listBillableServers() {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('server_billing')
    .select('server_id, org_id, hourly_rate_cents, last_billed_at, suspended_at, servers!inner(id, upcloud_uuid, state)')
    .is('suspended_at', null)
    .eq('servers.state', 'started')

  if (error) throw new Error(error.message)
  return data ?? []
}

export async function markServerBilled(serverId: string, billedAt: string) {
  const supabase = await createClient()
  await supabase.from('server_billing').update({ last_billed_at: billedAt }).eq('server_id', serverId)
}

export async function suspendServerBilling(serverId: string, suspendedAt: string) {
  const supabase = await createClient()
  await supabase
    .from('server_billing')
    .update({ last_billed_at: suspendedAt, suspended_at: suspendedAt })
    .eq('server_id', serverId)
}
/** One server's billing row, scoped to its org. Null when the server has none (created before billing existed). */
export async function getServerBilling(orgId: string, upcloudUuid: string) {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('server_billing')
    .select('hourly_rate_cents, last_billed_at, suspended_at, servers!inner(upcloud_uuid)')
    .eq('org_id', orgId)
    .eq('servers.upcloud_uuid', upcloudUuid)
    .maybeSingle()

  if (error) throw new Error(error.message)
  if (!data) return null
  return { hourly_rate_cents: data.hourly_rate_cents, last_billed_at: data.last_billed_at, suspended_at: data.suspended_at }
}
