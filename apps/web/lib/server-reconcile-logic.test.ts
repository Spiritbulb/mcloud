import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reconcilePlan, type ReconcileRow, type ReconcileVm } from './server-reconcile-logic.ts'

const NOW = Date.parse('2026-12-02T12:00:00Z')
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString()
const U1 = '00aa11bb-2222-4333-8444-000000000001'
const U2 = '00aa11bb-2222-4333-8444-000000000002'

function row(over: Partial<ReconcileRow>): ReconcileRow {
  return { id: 'r1', upcloud_uuid: U1, backend: 'upcloud', kind: 'cloud', lifecycle: 'active', created_at: ago(60), billed: true, ...over }
}
const vm = (uuid: string, labels: Record<string, string> = {}, state = 'started'): ReconcileVm => ({ uuid, state, labels })

test('a creating row whose VM carries its label is attached', () => {
  const plan = reconcilePlan([row({ lifecycle: 'creating', upcloud_uuid: null, created_at: ago(1) })], [vm(U1, { 'mcloud-server-id': 'r1' })], NOW, 'upcloud')
  assert.deepEqual(plan, [{ kind: 'attach', rowId: 'r1', uuid: U1, state: 'started' }])
})

test('a creating row with no VM is left alone for 15 minutes, then failed', () => {
  const young = row({ lifecycle: 'creating', upcloud_uuid: null, created_at: ago(14) })
  assert.deepEqual(reconcilePlan([young], [], NOW, 'upcloud'), [])
  const old = row({ lifecycle: 'creating', upcloud_uuid: null, created_at: ago(16) })
  assert.deepEqual(reconcilePlan([old], [], NOW, 'upcloud'), [{ kind: 'failCreate', rowId: 'r1' }])
})

test('a deleting row is finished, with or without its VM', () => {
  assert.deepEqual(reconcilePlan([row({ lifecycle: 'deleting' })], [vm(U1)], NOW, 'upcloud'), [{ kind: 'finishDelete', rowId: 'r1', uuid: U1 }])
  assert.deepEqual(reconcilePlan([row({ lifecycle: 'deleting' })], [], NOW, 'upcloud'), [{ kind: 'finishDelete', rowId: 'r1', uuid: U1 }])
  assert.deepEqual(reconcilePlan([row({ lifecycle: 'deleting', upcloud_uuid: null })], [], NOW, 'upcloud'), [{ kind: 'failCreate', rowId: 'r1' }])
})

test('an active row whose VM is gone is marked gone', () => {
  assert.deepEqual(reconcilePlan([row({})], [vm(U2)], NOW, 'upcloud'), [{ kind: 'markGone', rowId: 'r1' }])
})

test('an active upcloud row without billing is seeded; a reverb row never is', () => {
  assert.deepEqual(reconcilePlan([row({ billed: false })], [vm(U1)], NOW, 'upcloud'), [{ kind: 'seedBilling', rowId: 'r1' }])
  assert.deepEqual(reconcilePlan([row({ billed: false, backend: 'reverb' })], [vm(U1)], NOW, 'reverb'), [])
})

test('a healthy active row needs nothing', () => {
  assert.deepEqual(reconcilePlan([row({})], [vm(U1)], NOW, 'upcloud'), [])
})

test('a labelled VM with no row is reported, never deleted; an unlabelled one is ignored', () => {
  const plan = reconcilePlan([], [vm(U2, { 'mcloud-server-id': 'gone-row' }), vm(U1)], NOW, 'upcloud')
  assert.deepEqual(plan, [{ kind: 'reportOrphan', uuid: U2 }])
})

test('a labelled VM whose row is still creating is attached, not reported', () => {
  const plan = reconcilePlan([row({ lifecycle: 'creating', upcloud_uuid: null, created_at: ago(30) })], [vm(U1, { 'mcloud-server-id': 'r1' })], NOW, 'upcloud')
  assert.deepEqual(plan, [{ kind: 'attach', rowId: 'r1', uuid: U1, state: 'started' }])
})

test("rows of the other backend are never touched, even if their VM is missing here", () => {
  const theirs = [row({ backend: 'reverb' }), row({ id: 'r2', backend: 'reverb', lifecycle: 'deleting' }), row({ id: 'r3', backend: 'reverb', lifecycle: 'creating', upcloud_uuid: null, created_at: ago(99) })]
  assert.deepEqual(reconcilePlan(theirs, [], NOW, 'upcloud'), [])
})

test('gone rows are ignored', () => {
  assert.deepEqual(reconcilePlan([row({ lifecycle: 'gone' })], [], NOW, 'upcloud'), [])
})

test('own servers are never reconciled', () => {
  const own = [row({ kind: 'own', upcloud_uuid: U2 }), row({ id: 'r2', kind: 'own', lifecycle: 'deleting' }), row({ id: 'r3', kind: 'own', lifecycle: 'creating', upcloud_uuid: null, created_at: ago(99) })]
  assert.deepEqual(reconcilePlan(own, [], NOW, 'upcloud'), [])
})
