import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DOC_PATHS } from '../../../../../../lib/help-links.ts'
import {
    checklistProgress,
    checklistSteps,
    mergeChecklistState,
    parseChecklistState,
    readChecklistState,
    runChecklistSave,
    stepLabels,
    type ChecklistInput,
} from './setup-checklist-logic.ts'

const empty: ChecklistInput = {
    productCount: 0,
    paymentsEnabled: false,
    deliveryZoneCount: 0,
    hasLogo: false,
    orderCount: 0,
    linkShared: false,
}

test('the steps are product, payments, delivery, logo and share', () => {
    assert.deepEqual(checklistSteps(empty).map((s) => s.id), ['product', 'payments', 'delivery', 'logo', 'share'])
})

test('steps tick from the store data', () => {
    const done = (input: Partial<ChecklistInput>) =>
        checklistSteps({ ...empty, ...input }).filter((s) => s.done).map((s) => s.id)
    assert.deepEqual(done({ productCount: 2 }), ['product'])
    assert.deepEqual(done({ paymentsEnabled: true }), ['payments'])
    assert.deepEqual(done({ deliveryZoneCount: 1 }), ['delivery'])
    assert.deepEqual(done({ hasLogo: true }), ['logo'])
})

test('sharing counts as done after a first order or a copied link', () => {
    const share = (input: Partial<ChecklistInput>) => checklistSteps({ ...empty, ...input }).find((s) => s.id === 'share')!.done
    assert.equal(share({}), false)
    assert.equal(share({ orderCount: 1 }), true)
    assert.equal(share({ linkShared: true }), true)
})

test('progress counts the steps done', () => {
    const all = { ...empty, productCount: 1, paymentsEnabled: true, deliveryZoneCount: 1, hasLogo: true, linkShared: true }
    assert.deepEqual(checklistProgress(checklistSteps(all)), { done: 5, total: 5, complete: true })
    assert.deepEqual(checklistProgress(checklistSteps(empty)), { done: 0, total: 5, complete: false })
})

test('every step links to a settings page or action and a real doc', () => {
    for (const s of checklistSteps(empty)) {
        assert.ok(DOC_PATHS.includes(s.docPath), `${s.id}: ${s.docPath}`)
        assert.ok(s.id === 'share' ? s.tab === null : typeof s.tab === 'string', s.id)
        assert.ok(s.title && s.description, s.id)
    }
})

test('checklist state reads safely from any settings value', () => {
    assert.deepEqual(readChecklistState(null), {})
    assert.deepEqual(readChecklistState({ setup_checklist: 'x' }), {})
    assert.deepEqual(readChecklistState({ setup_checklist: { hidden: true, link_shared: 'yes' } }), { hidden: true })
})

test('merging keeps the other settings and earlier flags', () => {
    assert.deepEqual(mergeChecklistState(null, { hidden: true }), { setup_checklist: { hidden: true } })
    const settings = { themeId: 'classic-2', setup_checklist: { link_shared: true } }
    assert.deepEqual(mergeChecklistState(settings, { hidden: true }), {
        themeId: 'classic-2',
        setup_checklist: { link_shared: true, hidden: true },
    })
})

test('each step has a screen-reader status and distinct link names', () => {
    const [product] = checklistSteps({ ...empty, productCount: 1 })
    const [, payments] = checklistSteps(empty)
    assert.equal(stepLabels(product).status, 'Done')
    assert.equal(stepLabels(payments).status, 'To do')
    assert.equal(stepLabels(payments).start, 'Start: Set up payments')
    assert.equal(stepLabels(payments).learn, 'Learn how: Set up payments (opens in a new tab)')
})

test('hiding reports an error whether the save fails or throws', async () => {
    assert.equal(await runChecklistSave(async () => ({ ok: true })), null)
    assert.equal(await runChecklistSave(async () => ({ ok: false, error: 'No permission' })), 'No permission')
    assert.match(String(await runChecklistSave(async () => { throw new Error('network') })), /Could not save/)
})

test('the overview hands over the stored flags themselves, and they are read as such', () => {
    // getStoreOverview returns settings.setup_checklist (the inner object), not the whole settings.
    assert.deepEqual(parseChecklistState({ link_shared: true }), { link_shared: true })
    assert.deepEqual(parseChecklistState({ hidden: true, link_shared: 'yes' }), { hidden: true })
    assert.deepEqual(parseChecklistState(null), {})
})

test('the first-order banner remembers it was opened', () => {
    assert.equal(parseChecklistState({ first_order_seen: true }).first_order_seen, true)
    assert.equal(parseChecklistState({ first_order_seen: 'yes' }).first_order_seen, undefined)
    assert.deepEqual(mergeChecklistState({ setup_checklist: { hidden: true } }, { first_order_seen: true }), {
        setup_checklist: { hidden: true, first_order_seen: true },
    })
})
