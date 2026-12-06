// A custom domain keeps working for 3 days after the plan that includes it ends, then stops
// (owner's decision, 2026-12-04). An admin revoke has no end date and takes effect at once.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CUSTOM_DOMAIN_GRACE_DAYS, customDomainServed } from './domain-grace'

const NOW = new Date('2026-12-10T12:00:00Z')
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString()

test('the grace period is 3 days', () => {
    assert.equal(CUSTOM_DOMAIN_GRACE_DAYS, 3)
})

test('served while a plan with custom domains is active', () => {
    assert.equal(customDomainServed([{ plan: 'pro', status: 'active', period_end: daysAgo(-10) }], NOW), true)
    assert.equal(customDomainServed([{ plan: 'pro', status: 'active', period_end: null }], NOW), true)
})

test('served for 3 days after that plan lapsed', () => {
    assert.equal(customDomainServed([{ plan: 'pro', status: 'expired', period_end: daysAgo(2.9) }], NOW), true)
    assert.equal(customDomainServed([{ plan: 'pro', status: 'active', period_end: daysAgo(1) }], NOW), true)
})

test('not served once the 3 days are over', () => {
    assert.equal(customDomainServed([{ plan: 'pro', status: 'expired', period_end: daysAgo(3.1) }], NOW), false)
})

test('a plan without custom domains gives no grace', () => {
    assert.equal(customDomainServed([{ plan: 'free', status: 'expired', period_end: daysAgo(1) }], NOW), false)
    assert.equal(customDomainServed([], NOW), false)
})

test('an admin revoke (cancelled, no end date) stops it at once', () => {
    assert.equal(customDomainServed([{ plan: 'pro', status: 'cancelled', period_end: null }], NOW), false)
})
