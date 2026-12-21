// apps/web/lib/server-reconcile.ts
// Runs the reconcile plan (server-reconcile-logic.ts) against this deployment's database rows and
// its UpCloud. Server-only. Each action is tried on its own, so one failure does not stop the rest.
import 'server-only'
import { reconcilePlan, type ReconcileAction } from './server-reconcile-logic'
import { labelsOf } from './server-lifecycle'
import { deleteServerNow } from './server-lifecycle-deps'
import { attachUpcloudUuid, billedServerIds, listRowsForReconcile, markServersSynced, removeServerRow, serverBackend, setLifecycle, syncServerCache, type ServerRow } from './servers-db'
import { cacheRefreshPlan } from './server-cache-logic'
import { getServerState, listServers } from './upcloud'
import { adjustWallet, seedServerBilling } from './wallet'
import { hourlyRateCentsForMonthlyKes } from './wallet-math'
import { applyMarkup, PLAN_EUR_PRICE } from './pricing-dc'
import { getEurToKesRate } from './exchange-rate'

/** The same price the create route charges: plan EUR price, markup, today's EUR→KES rate. */
async function hourlyRateCentsFor(plan: string): Promise<number> {
  const eur = PLAN_EUR_PRICE[plan]
  if (!eur) throw new Error(`no price for plan ${plan}`)
  return hourlyRateCentsForMonthlyKes(Math.round(applyMarkup(eur) * (await getEurToKesRate())))
}

async function run(a: ReconcileAction, rows: Map<string, ServerRow>): Promise<string> {
  switch (a.kind) {
    case 'attach':
      await attachUpcloudUuid(a.rowId, a.uuid, a.state)
      return `attached ${a.uuid} to ${a.rowId}`
    case 'failCreate':
      await removeServerRow(a.rowId)
      return `removed unfinished row ${a.rowId}`
    case 'finishDelete':
      // One pass per run: issue the stop or the delete and come back next time.
      return `delete ${a.uuid}: ${await deleteServerNow({ id: a.rowId, upcloudUuid: a.uuid }, { waitMs: 0 })}`
    case 'markGone': {
      // Never trust a missing list entry alone: UpCloud must answer 404 for this server.
      const uuid = rows.get(a.rowId)?.upcloud_uuid
      if (uuid && (await getServerState(uuid)) !== null) return `kept ${a.rowId}: UpCloud still has ${uuid}`
      await setLifecycle(a.rowId, 'gone', 'The server no longer exists at UpCloud.')
      return `marked ${a.rowId} gone`
    }
    case 'seedBilling': {
      const row = rows.get(a.rowId)
      if (!row) return `skipped billing for ${a.rowId}: no row`
      const cents = await hourlyRateCentsFor(row.plan)
      await seedServerBilling({ serverId: row.id, orgId: row.org_id, hourlyRateCents: cents })
      await adjustWallet({ orgId: row.org_id, amountCents: -cents, kind: 'hourly_charge', serverId: row.id, metadata: { firstHour: true, seededBy: 'reconcile' } })
      return `seeded billing for ${a.rowId}`
    }
    case 'reportOrphan':
      console.error(`[reconcile] VM ${a.uuid} carries an mcloud-server-id label but has no row; left alone`)
      return `orphan ${a.uuid}`
  }
}

export async function reconcileServers(now = Date.now()): Promise<{ backend: string; done: string[]; failed: string[] }> {
  const backend = serverBackend()
  const [rows, vms] = await Promise.all([listRowsForReconcile(backend), listServers()])
  const billed = await billedServerIds(rows.map((r) => r.id))
  const plan = reconcilePlan(
    rows.map((r) => ({ ...r, billed: billed.has(r.id) })),
    vms.map((v) => ({ uuid: v.uuid, state: v.state, labels: labelsOf(v) })),
    now,
    backend,
  )
  const byId = new Map(rows.map((r) => [r.id, r]))
  const done: string[] = []
  const failed: string[] = []
  for (const a of plan) {
    try {
      done.push(await run(a, byId))
    } catch (e) {
      failed.push(`${a.kind} ${'rowId' in a ? a.rowId : a.uuid}: ${(e as Error).message}`)
    }
  }
  // Keep every active row's cached title, zone, plan and state current from the list already fetched:
  // billing charges only servers cached as 'started', and pages read this copy instead of UpCloud.
  try {
    const active = rows.flatMap((r) => (r.lifecycle === 'active' && r.upcloud_uuid ? [{ ...r, upcloud_uuid: r.upcloud_uuid }] : []))
    const refresh = cacheRefreshPlan(active, vms)
    await Promise.all([syncServerCache(refresh.changed), markServersSynced(refresh.unchanged)])
    if (refresh.changed.length) done.push(`refreshed ${refresh.changed.length} cached server(s)`)
  } catch (e) {
    failed.push(`refresh cache: ${(e as Error).message}`)
  }
  if (failed.length) console.error('[reconcile] failures', failed)
  return { backend, done, failed }
}
