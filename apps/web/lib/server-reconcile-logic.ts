// apps/web/lib/server-reconcile-logic.ts
// What the reconciler should do, given this deployment's rows and the VMs its UpCloud reports.
// Pure. It acts only on cloud rows (own servers have no VM) of its own backend (staging and production share the database), never
// deletes a VM it has no row for, and leaves a creating row alone while its create may still be
// running.
import { SERVER_ID_LABEL } from './server-lifecycle'
import type { ServerBackend, ServerKind } from './servers-db'

export type ReconcileRow = {
  id: string
  upcloud_uuid: string | null
  backend: string
  kind: ServerKind
  lifecycle: string
  created_at: string
  /** Whether a server_billing row exists. */
  billed: boolean
}

export type ReconcileVm = { uuid: string; state: string; labels: Record<string, string> }

export type ReconcileAction =
  | { kind: 'attach'; rowId: string; uuid: string; state: string }
  | { kind: 'failCreate'; rowId: string }
  | { kind: 'finishDelete'; rowId: string; uuid: string }
  | { kind: 'markGone'; rowId: string }
  | { kind: 'seedBilling'; rowId: string }
  | { kind: 'reportOrphan'; uuid: string }

/** A create request runs for well under this; a row still creating after it has failed. */
export const CREATING_GRACE_MS = 15 * 60_000

export function reconcilePlan(rows: ReconcileRow[], vms: ReconcileVm[], now: number, backend: ServerBackend): ReconcileAction[] {
  const mine = rows.filter((r) => r.backend === backend && r.kind === 'cloud' && r.lifecycle !== 'gone')
  const byUuid = new Map(vms.map((v) => [v.uuid, v]))
  const byLabel = new Map(vms.flatMap((v) => (v.labels[SERVER_ID_LABEL] ? [[v.labels[SERVER_ID_LABEL], v] as const] : [])))
  const actions: ReconcileAction[] = []

  for (const r of mine) {
    if (r.lifecycle === 'creating') {
      const vm = (r.upcloud_uuid && byUuid.get(r.upcloud_uuid)) || byLabel.get(r.id)
      if (vm) actions.push({ kind: 'attach', rowId: r.id, uuid: vm.uuid, state: vm.state })
      else if (now - Date.parse(r.created_at) > CREATING_GRACE_MS) actions.push({ kind: 'failCreate', rowId: r.id })
      continue
    }
    if (r.lifecycle === 'deleting') {
      // The delete flow treats a missing VM as done, so a deleting row is always handed to it.
      if (r.upcloud_uuid) actions.push({ kind: 'finishDelete', rowId: r.id, uuid: r.upcloud_uuid })
      else actions.push({ kind: 'failCreate', rowId: r.id })
      continue
    }
    if (r.lifecycle === 'active') {
      if (!r.upcloud_uuid || !byUuid.has(r.upcloud_uuid)) actions.push({ kind: 'markGone', rowId: r.id })
      else if (r.backend === 'upcloud' && !r.billed) actions.push({ kind: 'seedBilling', rowId: r.id })
    }
  }

  const rowIds = new Set(rows.map((r) => r.id))
  const rowUuids = new Set(rows.flatMap((r) => (r.upcloud_uuid ? [r.upcloud_uuid] : [])))
  for (const v of vms) {
    const label = v.labels[SERVER_ID_LABEL]
    if (label && !rowIds.has(label) && !rowUuids.has(v.uuid)) actions.push({ kind: 'reportOrphan', uuid: v.uuid })
  }
  return actions
}
