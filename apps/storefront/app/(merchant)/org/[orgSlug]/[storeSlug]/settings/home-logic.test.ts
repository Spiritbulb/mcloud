import { test } from 'node:test'
import assert from 'node:assert/strict'
import { joinParts, type SentencePart } from '@mcloud/ui/kit/reach/sentence-logic'
import { firstOrderBanner, greeting, hasSold, hourIn, money, todoRows, weekSentence } from './home-logic.ts'

const LINKS = { orders: '/o', toFulfil: '/o?filter=to-fulfil', analytics: '/a', reach: '/r', billing: '/b', reachApp: 'https://app' }
const week = (over: Partial<Parameters<typeof weekSentence>[0]> = {}) => weekSentence({
    currency: 'KES', ownSales: 0, ownOrders: 0, views: 38, reachKes: 0, reachOrders: 0, everSold: true, links: LINKS, ...over,
})
const href = (parts: SentencePart[], text: string) => parts.find((p) => typeof p !== 'string' && p.text === text) as { href: string } | undefined

test('greeting: by the time of day', () => {
    assert.equal(greeting('Wanjiru', 5), 'Morning, Wanjiru 👋')
    assert.equal(greeting('Wanjiru', 11), 'Morning, Wanjiru 👋')
    assert.equal(greeting('Wanjiru', 12), 'Afternoon, Wanjiru 👋')
    assert.equal(greeting('Wanjiru', 16), 'Afternoon, Wanjiru 👋')
    assert.equal(greeting('Wanjiru', 17), 'Evening, Wanjiru 👋')
    assert.equal(greeting('Wanjiru', 23), 'Evening, Wanjiru 👋')
    assert.equal(greeting('Wanjiru', 2), 'Evening, Wanjiru 👋')
    assert.equal(greeting(null, 9), 'Morning 👋')
    assert.equal(greeting('  ', 14), 'Afternoon 👋')
})

test('hourIn: the hour where the seller is, the same on the server and in the browser', () => {
    // 06:30 UTC is 09:30 in Nairobi (UTC+3).
    assert.equal(hourIn(new Date('2026-12-07T06:30:00Z'), 'Africa/Nairobi'), 9)
    assert.equal(hourIn(new Date('2026-12-07T22:10:00Z'), 'Africa/Nairobi'), 1)
})

test('money: the currency code, then the amount', () => {
    assert.equal(money(1450, 'KES'), 'KES 1,450')
    assert.equal(money(20, 'USD'), 'USD 20.00')
    assert.equal(hasSold(0, 0), false)
    assert.equal(hasSold(0, 1), true)
})

test('a week with sales on the shop', () => {
    const p = week({ ownSales: 1450, ownOrders: 1 })
    assert.equal(joinParts(p), 'This week 38 people visited your shop and you sold KES 1,450 from 1 order.')
    assert.equal(href(p, '38 people')?.href, '/a')
    assert.equal(href(p, 'KES 1,450')?.href, '/o')
    assert.equal(joinParts(week({ ownSales: 3000, ownOrders: 2, views: 1 })), 'This week 1 person visited your shop and you sold KES 3,000 from 2 orders.')
})

test('some of it through Reach, in a KES store: one total', () => {
    const p = week({ ownSales: 1450, ownOrders: 1, reachKes: 900, reachOrders: 1 })
    assert.equal(joinParts(p), 'This week 38 people visited your shop and you sold KES 2,350, KES 900 of it through Reach.')
    assert.equal(href(p, 'KES 900 of it through Reach')?.href, '/r')
})

test('a store in another currency: Reach (always KES) is stated separately, never added', () => {
    assert.equal(
        joinParts(week({ currency: 'USD', ownSales: 20, ownOrders: 1, reachKes: 900, reachOrders: 1 })),
        'This week 38 people visited your shop and you sold USD 20.00 from 1 order, and KES 900 through Reach.',
    )
})

test('sold only through Reach this week: still a sale', () => {
    const s = joinParts(week({ reachKes: 900, reachOrders: 1 }))
    assert.match(s, /you sold KES 900 through Reach/)
    assert.doesNotMatch(s, /first order could come|No sales/)
    assert.match(joinParts(week({ currency: 'USD', reachKes: 900, reachOrders: 1 })), /you sold KES 900 through Reach\./)
})

test('no sales this week, but sold before', () => {
    assert.equal(joinParts(week({ views: 12 })), 'This week 12 people visited your shop. No sales yet this week.')
    assert.equal(joinParts(week({ views: 0 })), 'No sales yet this week. Share your link to bring people in.')
})

test('never sold', () => {
    assert.equal(joinParts(week({ views: 12, everSold: false })), 'Your shop is live. 12 people have looked so far. Share your link and your first order could come today.')
    assert.equal(joinParts(week({ views: 1, everSold: false })), 'Your shop is live. 1 person has looked so far. Share your link and your first order could come today.')
    assert.equal(joinParts(week({ views: 0, everSold: false })), 'Your shop is live. Share your link and your first order could come today.')
})

test('never a zero', () => {
    for (const views of [0, 3]) for (const ownSales of [0, 500]) for (const reachKes of [0, 400]) for (const everSold of [true, false]) {
        const s = joinParts(week({ views, ownSales, ownOrders: ownSales ? 1 : 0, reachKes, reachOrders: reachKes ? 1 : 0, everSold: everSold || !!ownSales || !!reachKes }))
        assert.doesNotMatch(s, /(^|\s)0\s|KES 0\b/, s)
    }
})

test('first-order banner: the first paid order, until opened', () => {
    assert.equal(firstOrderBanner({ ownPaid: 1, reachEver: 0, weekOrders: 1, seen: true }), null)
    assert.equal(firstOrderBanner({ ownPaid: 0, reachEver: 0, weekOrders: 0, seen: false }), null)
    assert.equal(firstOrderBanner({ ownPaid: 5, reachEver: 2, weekOrders: 1, seen: false }), null, 'an established store never sees it')
    const own = firstOrderBanner({ ownPaid: 1, reachEver: 0, weekOrders: 1, seen: false })
    assert.equal(own?.title, 'Your first order is in! 🎉')
    assert.equal(own?.reach, false)
    const viaReach = firstOrderBanner({ ownPaid: 0, reachEver: 1, weekOrders: 1, seen: false })
    assert.equal(viaReach?.reach, true)
    assert.match(viaReach!.body, /Reach app/)
    assert.equal(firstOrderBanner({ ownPaid: 1, reachEver: 0, weekOrders: 0, seen: false }), null, 'a first order from before this week is not news')
})

const NO_TODO = { toDeliver: 0, reachToDeliver: 0, nudge: null, plan: 'free' as const, reach: null, links: LINKS }
const REACH = { weekKes: 0, weekOrders: 0, toDeliver: 0, everSold: 0, listed: true, approvalStatus: 'approved', payoutPhoneSet: true, areaName: null }

test('to do: nothing to do is no rows', () => {
    assert.deepEqual(todoRows(NO_TODO), [])
    assert.deepEqual(todoRows({ ...NO_TODO, reach: REACH }), [])
})

test('to do: deliveries, Reach deliveries, the plan nudge and the listing', () => {
    assert.deepEqual(todoRows({ ...NO_TODO, toDeliver: 2 }).map((r) => [r.title, r.href]), [['Deliver 2 orders', '/o?filter=to-fulfil']], 'lands on the list the count is of')
    assert.equal(todoRows({ ...NO_TODO, toDeliver: 1 })[0].title, 'Deliver 1 order')
    const reach = todoRows({ ...NO_TODO, reachToDeliver: 1, reach: { ...REACH, toDeliver: 1 } })[0]
    assert.deepEqual([reach.title, reach.href, reach.external], ['Deliver 1 Reach order. Open the Reach app', 'https://app', true])
    const nudge = todoRows({ ...NO_TODO, plan: 'free', nudge: { level: 'near', count: 40, limit: 50 } as never })[0]
    assert.equal(nudge.href, '/b')
    assert.match(nudge.title, /40 of the 50 orders/)
    assert.deepEqual(todoRows({ ...NO_TODO, reach: { ...REACH, approvalStatus: 'rejected' } }).map((r) => [r.title, r.href]),
        [['Reach turned down your listing. See why', '/r']])
    assert.deepEqual(todoRows({ ...NO_TODO, reach: { ...REACH, payoutPhoneSet: false } }).map((r) => r.title), ['Add the M-Pesa number Reach pays you on'])
    assert.deepEqual(todoRows({ ...NO_TODO, reach: { ...REACH, listed: false, payoutPhoneSet: false } }), [], 'an unlisted store is not asked for a payout number')
})

test('to do: a plan about to end, or just ended, points to Billing', () => {
    const now = new Date('2026-12-15T09:00:00Z')
    const ending = todoRows({ ...NO_TODO, now, planEnd: { level: 'ending', plan: 'hobby', at: '2026-12-20T09:00:00Z' } })
    assert.deepEqual(ending.map((r) => [r.id, r.href, r.tone]), [['plan-end', '/b', undefined]])
    assert.match(ending[0].title, /Hobby plan ends on 20 Dec/)
    const ended = todoRows({ ...NO_TODO, now, planEnd: { level: 'ended', plan: 'pro', at: '2026-12-10T09:00:00Z' } })
    assert.deepEqual(ended.map((r) => [r.id, r.tone]), [['plan-end', 'highlight']])
    assert.match(ended[0].title, /Visitors no longer see your paid sections/)
    assert.deepEqual(todoRows({ ...NO_TODO, planEnd: null }), [])
})

test('to do: a store never on Reach gets no Reach rows', () => {
    assert.deepEqual(todoRows({ ...NO_TODO, reachToDeliver: 3, reach: null }), [])
})
