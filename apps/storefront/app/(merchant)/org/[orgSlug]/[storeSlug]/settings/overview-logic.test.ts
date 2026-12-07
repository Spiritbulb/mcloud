import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatCurrency, funnelRate, overviewHeadline, overviewSummary, pendingRevenueHint } from './overview-logic.ts'

test('funnel rates are against views, clamped, and null without views', () => {
    assert.equal(funnelRate(5, 40), '12.5%')
    assert.equal(funnelRate(50, 40), '100.0%')
    assert.equal(funnelRate(0, 40), '0.0%')
    assert.equal(funnelRate(3, 0), null)
})

test('headlines follow whether money has come in', () => {
    assert.equal(overviewHeadline('Reach', true), 'Reach is making money.')
    assert.equal(overviewHeadline('Reach', false), 'Reach is ready to sell.')
})

test('the summary names the amount once there is one', () => {
    assert.match(overviewSummary({ revenue: 581, currency: 'KES' }), /earned .*581/)
    assert.match(overviewSummary({ revenue: 0, currency: 'KES' }), /first order/)
})

test('currency formatting has no decimals', () => {
    assert.match(formatCurrency(2795.6, 'KES'), /2,796/)
})

test('pending revenue hint names the amount and order count, and hides when there is none', () => {
    assert.equal(pendingRevenueHint(3180, 1, 'KES'), `${formatCurrency(3180, 'KES')} pending in 1 order`)
    assert.equal(pendingRevenueHint(17690, 6, 'KES'), `${formatCurrency(17690, 'KES')} pending in 6 orders`)
    assert.equal(pendingRevenueHint(0, 0, 'KES'), null)
    assert.equal(pendingRevenueHint(undefined, undefined, 'KES'), null) // payload from before the split
})
