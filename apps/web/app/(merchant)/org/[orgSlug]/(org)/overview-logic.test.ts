import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
    coverageEnd,
    needsYou,
    salesSummary,
    storeActivity,
    walletRunwayDays,
    type ActiveSub,
    type NeedsYouInput,
    type OverviewOrder,
} from './overview-logic.ts'

const NOW = Date.parse('2026-11-27T12:00:00Z')
const DAY = 86_400_000
const iso = (ms: number) => new Date(ms).toISOString()
const sub = (store_id: string, plan: string | null, endMs: number | null, status = 'active'): ActiveSub => ({
    store_id,
    plan,
    status,
    period_end: endMs === null ? null : iso(endMs),
})

const stores = [
    { id: 'A', name: 'spiritb', slug: 'spiritb' },
    { id: 'B', name: 'Munch Hub', slug: 'munch' },
]
const order = (o: Partial<OverviewOrder> & { store_id: string }): OverviewOrder => ({
    status: 'paid',
    fulfillment_status: null,
    is_donation: null,
    payment_status: null,
    created_at: iso(NOW - 5 * DAY),
    total: 100,
    currency: 'KES',
    ...o,
})
const base = (over: Partial<NeedsYouInput> = {}): NeedsYouInput => ({
    orgSlug: 'acme',
    stores,
    orders: [],
    money: { status: 'ok', balanceCents: 10_000_000, subs: [], hourlyRatesCents: [] },
    orderHref: (slug, filter) => `/s/${slug}?filter=${filter}`,
    ...over,
})
const money = (balanceCents: number, subs: ActiveSub[], hourlyRatesCents: number[] = []) =>
    ({ status: 'ok', balanceCents, subs, hourlyRatesCents }) as const

test('coverageEnd: renewed early takes the later end', () => {
    const r = coverageEnd([sub('A', 'pro', NOW + 3 * DAY), sub('A', 'pro', NOW + 33 * DAY)], NOW)
    assert.deepEqual(r, { end: NOW + 33 * DAY, plan: 'pro' })
})

test('coverageEnd: admin grant wins as open-ended', () => {
    assert.equal(coverageEnd([sub('A', 'pro', NOW + DAY), sub('A', 'pro', null)], NOW), 'open-ended')
})

test('coverageEnd: expired, pending and unknown-plan rows are ignored', () => {
    assert.equal(coverageEnd([sub('A', 'pro', NOW - DAY)], NOW), null)
    assert.equal(coverageEnd([sub('A', 'pro', NOW + DAY, 'pending')], NOW), null)
    assert.equal(coverageEnd([sub('A', 'gold', NOW + DAY)], NOW), null)
    assert.equal(coverageEnd([], NOW), null)
})

test('renewal with an empty wallet asks for a top-up first', () => {
    const { items } = needsYou(base({ money: money(200, [sub('A', 'pro', NOW + 3 * DAY)]) }), NOW)
    assert.equal(items.length, 1)
    assert.equal(items[0].kind, 'renew')
    assert.equal(items[0].title, "Renew spiritb's Pro")
    assert.equal(items[0].detail, 'Expires in 3 days · top up KES 2,793 first')
    assert.equal(items[0].action, 'Top up')
    assert.equal(items[0].href, '/org/acme/billing')
})

test('renewal with enough wallet says Renew', () => {
    const { items } = needsYou(base({ money: money(300_000, [sub('A', 'pro', NOW + 3 * DAY)]) }), NOW)
    assert.equal(items[0].action, 'Renew')
    assert.equal(items[0].detail, 'Expires in 3 days · KES 2,795')
})

test('renewals due together compete for the same wallet, soonest first', () => {
    const { items } = needsYou(
        base({ money: money(300_000, [sub('A', 'pro', NOW + 2 * DAY), sub('B', 'hobby', NOW + 5 * DAY)]) }),
        NOW,
    )
    assert.deepEqual(items.map((i) => i.id), ['renew:A', 'renew:B'])
    assert.equal(items[0].action, 'Renew')
    assert.equal(items[0].detail, 'Expires in 2 days · KES 2,795')
    assert.equal(items[1].action, 'Top up')
    assert.equal(items[1].detail, 'Expires in 5 days · top up KES 590 first')
})

test('singular day and soonest first', () => {
    const { items } = needsYou(
        base({ money: money(9_000_000, [sub('A', 'pro', NOW + 5 * DAY), sub('B', 'hobby', NOW + 3_600_000)]) }),
        NOW,
    )
    assert.deepEqual(items.map((i) => i.id), ['renew:B', 'renew:A'])
    assert.equal(items[0].detail, 'Expires in 1 day · KES 795')
})

test('store renewed early gets no renew item', () => {
    const { items } = needsYou(
        base({ money: money(9_000_000, [sub('A', 'pro', NOW + 3 * DAY), sub('A', 'pro', NOW + 33 * DAY)]) }),
        NOW,
    )
    assert.equal(items.length, 0)
})

test('admin-granted store gets no renew item', () => {
    const { items } = needsYou(
        base({ money: money(9_000_000, [sub('A', 'pro', NOW + 3 * DAY), sub('A', 'pro', null)]) }),
        NOW,
    )
    assert.equal(items.length, 0)
})

test('plan expiring beyond 7 days is quiet', () => {
    const { items } = needsYou(base({ money: money(9_000_000, [sub('A', 'pro', NOW + 8 * DAY)]) }), NOW)
    assert.equal(items.length, 0)
})

test('wallet runway', () => {
    const days = walletRunwayDays(10_000, [100, 50])!
    assert.ok(Math.abs(days - 10_000 / 150 / 24) < 1e-9)
    assert.ok(days > 2.7 && days < 2.8)
    assert.equal(walletRunwayDays(10_000, []), null)
    const { items } = needsYou(base({ money: money(10_000, [], [100, 50]) }), NOW)
    assert.equal(items[0].kind, 'runway')
    assert.equal(items[0].id, 'runway')
    assert.equal(items[0].title, 'Wallet covers about 2 days of servers')
    assert.equal(items[0].action, 'Top up')
    assert.ok(!items.some((i) => i.kind === 'low-balance'))
})

test('runway under a day, and no runway item without rates or with long cover', () => {
    const { items } = needsYou(base({ money: money(1_000, [], [100]) }), NOW)
    assert.equal(items[0].title, 'Wallet covers less than a day of servers')
    assert.equal(needsYou(base({ money: money(10_000, [], []) }), NOW).items.some((i) => i.kind === 'runway'), false)
    assert.equal(needsYou(base({ money: money(100_000_000, [], [100]) }), NOW).items.length, 0)
})

test('low-balance fallback', () => {
    const { items } = needsYou(base({ money: money(200, [sub('A', 'pro', NOW + 40 * DAY)]) }), NOW)
    assert.equal(items.length, 1)
    assert.equal(items[0].kind, 'low-balance')
    assert.equal(items[0].title, 'Wallet is low (KES 2)')
    const withRenew = needsYou(base({ money: money(200, [sub('A', 'pro', NOW + DAY)]) }), NOW).items
    assert.deepEqual(withRenew.map((i) => i.kind), ['renew'])
    assert.equal(needsYou(base({ money: money(75_000, []) }), NOW).items.length, 0)
})

test('low-balance is quiet when the org owes nothing (free stores, no servers)', () => {
    assert.deepEqual(needsYou(base({ money: money(0, []) }), NOW).items, [])
    // an expired or pending paid row does not make the org billable either
    const lapsed = [sub('A', 'pro', NOW - DAY), sub('B', 'hobby', NOW + 40 * DAY, 'pending')]
    assert.deepEqual(needsYou(base({ money: money(0, lapsed) }), NOW).items, [])
})

test('low-balance shows for a running server even when the runway is long', () => {
    // KES 7 at 1 cent/hour lasts ~29 days, so no runway item, but the balance is under KES 750
    const { items } = needsYou(base({ money: money(700, [], [1]) }), NOW)
    assert.deepEqual(items.map((i) => i.kind), ['low-balance'])
})

test('hidden money yields no money items and stays complete', () => {
    const r = needsYou(base({ money: { status: 'hidden' } }), NOW)
    assert.deepEqual(r.items, [])
    assert.equal(r.complete, true)
})

test('order items per store', () => {
    const orders = [
        ...[1, 2, 3].map(() => order({ store_id: 'A' })),
        order({ store_id: 'B' }),
        order({ store_id: 'A', status: 'pending', payment_status: 'failed', created_at: iso(NOW - 3 * 3_600_000 - 60_000) }),
        order({ store_id: 'B', status: 'pending', payment_status: 'underpaid', created_at: iso(NOW - 40 * DAY) }),
    ]
    const { items, complete } = needsYou(base({ orders }), NOW)
    assert.deepEqual(items.map((i) => i.id), ['fulfil:A', 'fulfil:B', 'confirm:A'])
    assert.equal(items[0].title, '3 to fulfil')
    assert.equal(items[0].href, '/s/spiritb?filter=to-fulfil')
    assert.equal(items[2].title, '1 payment to confirm')
    assert.equal(items[2].detail, 'spiritb · oldest waiting 3 h')
    assert.equal(complete, true)
})

test('recent underpaid shows, after confirm, and fulfil sorts by count', () => {
    const orders = [
        order({ store_id: 'B', status: 'pending', payment_status: 'underpaid', created_at: iso(NOW - 10 * DAY) }),
        order({ store_id: 'B' }),
        order({ store_id: 'A', status: 'pending', payment_status: 'pending', created_at: iso(NOW - 5 * 3_600_000) }),
        order({ store_id: 'A', status: 'pending', payment_status: 'pending', created_at: iso(NOW - 6 * 3_600_000) }),
    ]
    const { items } = needsYou(base({ orders }), NOW)
    assert.deepEqual(items.map((i) => i.id), ['fulfil:B', 'confirm:A', 'underpaid:B'])
    assert.equal(items[1].title, '2 payments to confirm')
    assert.equal(items[1].detail, 'spiritb · oldest waiting 6 h')
    assert.equal(items[2].title, '1 underpaid')
})

test('paid donation unfulfilled is not to fulfil', () => {
    const { items } = needsYou(base({ orders: [order({ store_id: 'A', is_donation: 'true', payment_status: 'completed' })] }), NOW)
    assert.equal(items.length, 0)
})

test('incomplete when a query failed', () => {
    assert.equal(needsYou(base({ orders: null }), NOW).complete, false)
    assert.equal(needsYou(base({ money: { status: 'error' } }), NOW).complete, false)
})

test('final order across kinds', () => {
    const { items } = needsYou(
        base({
            orders: [order({ store_id: 'A' })],
            money: money(10_000, [sub('A', 'pro', NOW + DAY)], [100]),
        }),
        NOW,
    )
    assert.deepEqual(items.map((i) => i.kind), ['renew', 'runway', 'fulfil'])
})

test('top-up amount rounds up so it always covers the price', () => {
    const { items } = needsYou(base({ money: money(251, [sub('A', 'pro', NOW + 3 * DAY)]) }), NOW)
    assert.ok(items[0].detail.includes('top up KES 2,793 first'))
})

test('negative balance asks for price plus the debt', () => {
    const { items } = needsYou(base({ money: money(-500, [sub('A', 'pro', NOW + 3 * DAY)]) }), NOW)
    assert.ok(items[0].detail.includes('top up KES 2,800 first'))
})

test('plan expiring in exactly 7 days is listed', () => {
    const { items } = needsYou(base({ money: money(9_000_000, [sub('A', 'pro', NOW + 7 * DAY)]) }), NOW)
    assert.equal(items.length, 1)
    assert.equal(items[0].detail, 'Expires in 7 days · KES 2,795')
})

test('runway of exactly 7 days is quiet', () => {
    assert.equal(walletRunwayDays(16_800, [100]), 7)
    // KES 168 is also below the low-balance threshold, so only assert there is no runway item
    assert.equal(needsYou(base({ money: money(16_800, [], [100]) }), NOW).items.some((i) => i.kind === 'runway'), false)
})

test('salesSummary: currencies are never summed', () => {
    const r = salesSummary(
        [order({ store_id: 'A', total: 1000 }), order({ store_id: 'A', total: 20, currency: 'usd' })],
        NOW,
    )
    assert.equal(r.sales.length, 2)
    assert.equal(r.sales.find((s) => s.currency === 'KES')?.last30, 1000)
    assert.equal(r.sales.find((s) => s.currency === 'USD')?.last30, 20)
})

test('salesSummary: completed donations are separate from sales, incomplete ones are in neither', () => {
    const r = salesSummary(
        [
            order({ store_id: 'A', total: 500, is_donation: 'true', payment_status: 'completed' }),
            order({ store_id: 'A', total: 700, is_donation: true, payment_status: 'pending', status: 'pending' }),
        ],
        NOW,
    )
    assert.deepEqual(r.sales, [])
    assert.deepEqual(r.donations, [{ currency: 'KES', last30: 500, count30: 1 }])
})

test('salesSummary: donations older than 30 days are ignored', () => {
    const r = salesSummary(
        [order({ store_id: 'A', is_donation: 'true', payment_status: 'completed', created_at: iso(NOW - 40 * DAY) })],
        NOW,
    )
    assert.deepEqual(r.donations, [])
})

test('salesSummary: refunded orders are not sales', () => {
    const r = salesSummary([order({ store_id: 'A', status: 'refunded' })], NOW)
    assert.deepEqual(r.sales, [])
})

test('storeActivity: sales30, dominant currency and open orders per store', () => {
    const m = storeActivity(
        [
            order({ store_id: 'A', total: 1000, fulfillment_status: 'fulfilled' }),
            order({ store_id: 'A', total: 500 }),
            order({ store_id: 'A', total: 900, created_at: iso(NOW - 40 * DAY), fulfillment_status: 'fulfilled' }),
        ],
        NOW,
    )
    assert.deepEqual(m.get('A'), { sales30: 1500, currency: 'KES', openOrders: 1 })
    assert.equal(m.has('B'), false)
})

test('storeActivity: open orders count to-confirm and recent underpaid once each', () => {
    const m = storeActivity(
        [
            order({ store_id: 'A', status: 'pending', created_at: iso(NOW - 5 * 3_600_000) }),
            order({ store_id: 'A', status: 'pending', payment_status: 'underpaid' }),
            order({ store_id: 'A', status: 'pending', payment_status: 'underpaid', created_at: iso(NOW - 40 * DAY) }),
        ],
        NOW,
    )
    assert.equal(m.get('A')?.openOrders, 2)
    assert.equal(m.get('A')?.sales30, 0)
})

test('paid unfulfilled order older than 60 days still needs you but is not a sale this month', () => {
    const old = order({ store_id: 'A', total: 4000, created_at: iso(NOW - 80 * DAY) })
    assert.deepEqual(needsYou(base({ orders: [old] }), NOW).items.map((i) => i.id), ['fulfil:A'])
    assert.equal(storeActivity([old], NOW).get('A')?.openOrders, 1)
    assert.equal(storeActivity([old], NOW).get('A')?.sales30, 0)
    assert.deepEqual(salesSummary([old], NOW).sales, [])
})

test('storeActivity: sales30 sums only the dominant currency', () => {
    const m = storeActivity(
        [
            order({ store_id: 'A', total: 1000, fulfillment_status: 'fulfilled' }),
            order({ store_id: 'A', total: 2000, fulfillment_status: 'fulfilled' }),
            order({ store_id: 'A', total: 50, currency: 'USD', fulfillment_status: 'fulfilled' }),
        ],
        NOW,
    )
    assert.deepEqual(m.get('A'), { sales30: 3000, currency: 'KES', openOrders: 0 })
})

test('storeActivity: currency ties break alphabetically and are upper-cased', () => {
    const m = storeActivity(
        [order({ store_id: 'A', currency: 'usd' }), order({ store_id: 'A', currency: 'KES' })],
        NOW,
    )
    assert.equal(m.get('A')?.currency, 'KES')
})
