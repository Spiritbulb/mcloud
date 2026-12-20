// packages/merchant/src/plans.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  PLAN_LIMITS,
  planFromActiveRow,
  isOverLimit,
  planHasFeature,
  planAllowsRequired,
  limitMessage,
  monthlyOrderMessage,
  nextPlan,
  planEndMessage,
  planEndNotice,
  planPriceLine,
  monthlyOrderNudge,
  nairobiMonthStart,
} from './plans.ts'

test('PLAN_LIMITS has the locked tier values', () => {
  assert.equal(PLAN_LIMITS.free.products, 20)
  assert.equal(PLAN_LIMITS.free.members, 1)
  assert.equal(PLAN_LIMITS.free.monthlyOrders, 50)
  assert.equal(PLAN_LIMITS.hobby.products, 200)
  assert.equal(PLAN_LIMITS.hobby.members, 3)
  assert.equal(PLAN_LIMITS.hobby.monthlyOrders, 500)
  assert.equal(PLAN_LIMITS.pro.products, Infinity)
  assert.equal(PLAN_LIMITS.pro.members, 10)
  assert.equal(PLAN_LIMITS.pro.monthlyOrders, Infinity)
})

test('feature flags match the tier table', () => {
  assert.equal(PLAN_LIMITS.free.features.customDomain, false)
  assert.equal(PLAN_LIMITS.hobby.features.customDomain, true)
  assert.equal(PLAN_LIMITS.hobby.features.advancedAnalytics, true)
  assert.equal(PLAN_LIMITS.hobby.features.blogPages, true)
  assert.equal(PLAN_LIMITS.hobby.features.removeBranding, false)
  assert.equal(PLAN_LIMITS.hobby.features.prioritySupport, false)
  assert.equal(PLAN_LIMITS.pro.features.removeBranding, true)
  assert.equal(PLAN_LIMITS.pro.features.prioritySupport, true)
})

test('planFromActiveRow derives the tier', () => {
  assert.equal(planFromActiveRow(null), 'free')
  assert.equal(planFromActiveRow(undefined), 'free')
  assert.equal(planFromActiveRow({ plan: 'pro', status: 'active' }), 'pro')
  assert.equal(planFromActiveRow({ plan: 'hobby', status: 'active' }), 'hobby')
  assert.equal(planFromActiveRow({ plan: 'pro', status: 'cancelled' }), 'free')
  assert.equal(planFromActiveRow({ plan: null, status: 'active' }), 'free')
  assert.equal(planFromActiveRow({ plan: 'weird', status: 'active' }), 'free')
})

test('isOverLimit: finite compares, Infinity never over', () => {
  assert.equal(isOverLimit(19, 20), false)
  assert.equal(isOverLimit(20, 20), true)
  assert.equal(isOverLimit(21, 20), true)
  assert.equal(isOverLimit(999999, Infinity), false)
})

test('planHasFeature reads the map', () => {
  assert.equal(planHasFeature('free', 'customDomain'), false)
  assert.equal(planHasFeature('hobby', 'customDomain'), true)
  assert.equal(planHasFeature('hobby', 'removeBranding'), false)
  assert.equal(planHasFeature('pro', 'removeBranding'), true)
})

test('planAllowsRequired ranks tiers', () => {
  assert.equal(planAllowsRequired('free', 'hobby'), false)
  assert.equal(planAllowsRequired('hobby', 'hobby'), true)
  assert.equal(planAllowsRequired('pro', 'hobby'), true)
  assert.equal(planAllowsRequired('hobby', 'pro'), false)
  assert.equal(planAllowsRequired('pro', 'pro'), true)
})

test('limitMessage has no dashes and names the plan and noun', () => {
  const msg = limitMessage('free', 'products', 20)
  assert.match(msg, /free/)
  assert.match(msg, /20 products/)
  assert.equal(msg.includes('-'), false)
  assert.equal(msg.includes('–'), false)
  assert.equal(msg.includes('—'), false)
})

test('resolvePlan: best active, unexpired row wins; newer inactive rows do not mask it', async () => {
  const { resolvePlan, isPaidPlan } = await import('./plans.ts')
  const now = new Date('2026-10-12T00:00:00Z')
  assert.equal(resolvePlan([], now), 'free')
  assert.equal(resolvePlan(null, now), 'free')
  assert.equal(resolvePlan([{ plan: 'pro', status: 'active' }], now), 'pro')
  // a newer pending/cancelled row does not hide an active one
  assert.equal(resolvePlan([
    { plan: 'pro', status: 'pending' }, { plan: 'hobby', status: 'cancelled' }, { plan: 'pro', status: 'active' },
  ], now), 'pro')
  // highest active tier wins regardless of order
  assert.equal(resolvePlan([{ plan: 'hobby', status: 'active' }, { plan: 'pro', status: 'active' }], now), 'pro')
  assert.equal(resolvePlan([{ plan: 'pro', status: 'active' }, { plan: 'hobby', status: 'active' }], now), 'pro')
  // a lapsed active row grants nothing; no period_end never expires
  assert.equal(resolvePlan([{ plan: 'pro', status: 'active', period_end: '2026-10-01T00:00:00Z' }], now), 'free')
  assert.equal(resolvePlan([{ plan: 'pro', status: 'active', period_end: '2026-11-01T00:00:00Z' }], now), 'pro')
  assert.equal(resolvePlan([{ plan: 'pro', status: 'active', period_end: null }], now), 'pro')
  // expired Pro row, still-valid Hobby row
  assert.equal(resolvePlan([
    { plan: 'pro', status: 'active', period_end: '2026-10-01T00:00:00Z' },
    { plan: 'hobby', status: 'active', period_end: '2026-11-01T00:00:00Z' },
  ], now), 'hobby')
  // unknown plan names are free
  assert.equal(resolvePlan([{ plan: 'enterprise', status: 'active' }], now), 'free')
  assert.equal(isPaidPlan('free'), false)
  assert.equal(isPaidPlan('hobby'), true)
})

test('nairobiMonthStart is the first of the Nairobi month, as a UTC instant', () => {
  // 21:30 UTC on 30 Nov is 00:30 on 1 Dec in Nairobi: December has started there.
  assert.equal(nairobiMonthStart(new Date('2026-11-30T21:30:00Z')).toISOString(), '2026-11-30T21:00:00.000Z')
  assert.equal(nairobiMonthStart(new Date('2026-11-15T10:00:00Z')).toISOString(), '2026-10-31T21:00:00.000Z')
  assert.equal(nairobiMonthStart(new Date('2027-01-01T00:00:00Z')).toISOString(), '2026-12-31T21:00:00.000Z')
})

test('monthlyOrderNudge is quiet below 80% and on unlimited plans', () => {
  assert.equal(monthlyOrderNudge('free', 0), null)
  assert.equal(monthlyOrderNudge('free', 39), null)
  assert.equal(monthlyOrderNudge('pro', 1_000_000), null)
})

test('monthlyOrderNudge warns near the cap and flags reaching it', () => {
  assert.deepEqual(monthlyOrderNudge('free', 40), { level: 'near', count: 40, limit: 50 })
  assert.deepEqual(monthlyOrderNudge('free', 50), { level: 'over', count: 50, limit: 50 })
  assert.deepEqual(monthlyOrderNudge('hobby', 600), { level: 'over', count: 600, limit: 500 })
})

test('monthlyOrderMessage names the plan, counts, and never says checkout stops', () => {
  const near = monthlyOrderMessage({ level: 'near', count: 42, limit: 50 }, 'free')
  assert.match(near, /42 of the 50 orders/)
  assert.match(near, /Free plan/)
  const over = monthlyOrderMessage({ level: 'over', count: 61, limit: 50 }, 'free')
  assert.match(over, /61 orders/)
  assert.match(over, /still/)
  for (const m of [near, over]) assert.doesNotMatch(m, /[-–—]/)
})

test('monthlyOrderMessage says what the next plan allows and costs', () => {
  const free = monthlyOrderMessage({ level: 'near', count: 42, limit: 50 }, 'free')
  assert.match(free, /Hobby allows 500 orders a month for KSh 795\./)
  const hobby = monthlyOrderMessage({ level: 'over', count: 512, limit: 500 }, 'hobby')
  assert.match(hobby, /Pro has no monthly order limit for KSh 2,795\./)
})

test('nextPlan steps up one tier and stops at Pro', () => {
  assert.equal(nextPlan('free'), 'hobby')
  assert.equal(nextPlan('hobby'), 'pro')
  assert.equal(nextPlan('pro'), null)
})

test('planPriceLine reads the price from PLAN_PRICE_KES', () => {
  assert.equal(planPriceLine('hobby'), 'Hobby is KSh 795 a month.')
  assert.equal(planPriceLine('pro'), 'Pro is KSh 2,795 a month.')
})

test('planEndNotice warns in the last 7 days of a paid plan', () => {
  const now = new Date('2026-12-15T09:00:00Z')
  const soon = [{ plan: 'hobby', status: 'active', period_end: '2026-12-20T09:00:00Z' }]
  assert.deepEqual(planEndNotice(soon, now), { level: 'ending', plan: 'hobby', at: '2026-12-20T09:00:00.000Z' })
  const later = [{ plan: 'hobby', status: 'active', period_end: '2027-01-10T09:00:00Z' }]
  assert.equal(planEndNotice(later, now), null)
})

test('planEndNotice stays quiet when a renewal or an admin grant carries on', () => {
  const now = new Date('2026-12-15T09:00:00Z')
  const renewed = [
    { plan: 'hobby', status: 'active', period_end: '2026-12-18T09:00:00Z' },
    { plan: 'hobby', status: 'active', period_end: '2027-01-18T09:00:00Z' },
  ]
  assert.equal(planEndNotice(renewed, now), null)
  const granted = [
    { plan: 'pro', status: 'active', period_end: null },
    { plan: 'hobby', status: 'active', period_end: '2026-12-16T09:00:00Z' },
  ]
  assert.equal(planEndNotice(granted, now), null)
})

test('planEndNotice reports a lapse for 30 days, then forgets it', () => {
  const now = new Date('2026-12-15T09:00:00Z')
  const lapsed = [
    { plan: 'pro', status: 'expired', period_end: '2026-10-01T09:00:00Z' },
    { plan: 'hobby', status: 'expired', period_end: '2026-12-10T09:00:00Z' },
  ]
  assert.deepEqual(planEndNotice(lapsed, now), { level: 'ended', plan: 'hobby', at: '2026-12-10T09:00:00.000Z' })
  // Still 'active' in the table because the hourly job has not run yet: the same.
  assert.equal(planEndNotice([{ plan: 'hobby', status: 'active', period_end: '2026-12-15T08:00:00Z' }], now)?.level, 'ended')
  assert.equal(planEndNotice([{ plan: 'hobby', status: 'expired', period_end: '2026-11-01T09:00:00Z' }], now), null)
  // Never paid, or only a cancelled or pending row: nothing to say.
  assert.equal(planEndNotice([], now), null)
  assert.equal(planEndNotice([{ plan: 'hobby', status: 'pending', period_end: '2026-12-10T09:00:00Z' }], now), null)
})

test('planEndMessage gives the Nairobi day and never uses dashes', () => {
  const now = new Date('2026-12-15T09:00:00Z')
  // 21:30 UTC on the 20th is already the 21st in Nairobi.
  const ending = planEndMessage({ level: 'ending', plan: 'hobby', at: '2026-12-20T21:30:00Z' }, now)
  assert.match(ending, /Hobby plan ends on 21 Dec\./)
  const ended = planEndMessage({ level: 'ended', plan: 'pro', at: '2026-12-10T09:00:00Z' }, now)
  assert.match(ended, /Pro plan ended on 10 Dec\. Visitors no longer see your paid sections/)
  const nextYear = planEndMessage({ level: 'ending', plan: 'pro', at: '2027-01-02T09:00:00Z' }, now)
  assert.match(nextYear, /2 Jan 2027/)
  for (const m of [ending, ended, nextYear]) assert.doesNotMatch(m, /[-–—]/)
})

test('page limits count Home: Free 3, Hobby 10, Pro unlimited', () => {
  assert.equal(PLAN_LIMITS.free.pages, 3)
  assert.equal(PLAN_LIMITS.hobby.pages, 10)
  assert.equal(PLAN_LIMITS.pro.pages, Infinity)
})
