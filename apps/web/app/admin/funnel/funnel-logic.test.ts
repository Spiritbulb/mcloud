import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildFunnel, biggestDrop, formatShare, linkShared } from './funnel-logic.ts'

const stores = [
    { id: 'a', settings: null },
    { id: 'b', settings: { setup_checklist: { link_shared: true } } },
    { id: 'c', settings: {} },
    { id: 'd', settings: { setup_checklist: { link_shared: 'yes' } } },
]

const base = {
    startVisits: 10,
    stores,
    withProduct: ['a', 'b', 'c'],
    withPayments: ['a', 'b'],
    withVisit: ['a'],
    withOrder: ['a'],
    withPaidPlan: [] as string[],
}

test('counts each step among the stores created, in funnel order', () => {
    const steps = buildFunnel(base)
    assert.deepEqual(steps.map((s) => [s.id, s.count]), [
        ['start', 10],
        ['store', 4],
        ['product', 3],
        ['payments', 2],
        ['visitor', 2],
        ['order', 1],
        ['paid_plan', 0],
    ])
    assert.equal(steps[2].shareOfStores, 0.75)
    assert.equal(steps[0].shareOfStores, null)
})

test('ignores ids of stores outside the window and counts a store once', () => {
    const steps = buildFunnel({ ...base, withProduct: ['a', 'a', 'old', 'b', 'c'] })
    assert.equal(steps.find((s) => s.id === 'product')?.count, 3)
})

test('a shared link counts as reaching people, only when the flag is really true', () => {
    assert.equal(linkShared({ setup_checklist: { link_shared: true } }), true)
    assert.equal(linkShared({ setup_checklist: { link_shared: 'yes' } }), false)
    assert.equal(linkShared(null), false)
    assert.equal(linkShared('x'), false)
})

test('lost counts stores that reached the step before but not this one', () => {
    const steps = buildFunnel(base)
    const lost = Object.fromEntries(steps.map((s) => [s.id, s.lostFromPrevious]))
    // payments {a, b} both reached people (a had a visit, b shared its link), so none is lost there.
    assert.deepEqual(lost, { start: null, store: null, product: 1, payments: 1, visitor: 0, order: 1, paid_plan: 1 })
})

test('start page not recorded yet stays null, and no stores means no shares', () => {
    const steps = buildFunnel({ ...base, startVisits: null, stores: [] })
    assert.equal(steps[0].count, null)
    assert.equal(steps[1].count, 0)
    assert.equal(steps[2].shareOfStores, null)
    assert.equal(biggestDrop(steps), null)
})

test('biggest drop is the step that loses the most stores', () => {
    const steps = buildFunnel({ ...base, withPayments: [] })
    assert.equal(biggestDrop(steps)?.id, 'payments')
})

test('formats shares as whole percents', () => {
    assert.equal(formatShare(0.756), '76%')
    assert.equal(formatShare(null), '–')
})
