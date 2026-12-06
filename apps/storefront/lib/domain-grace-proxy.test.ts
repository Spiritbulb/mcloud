// A custom domain stops being served 3 days after the plan that includes it ends (owner's decision,
// 2026-12-04; rule in @mcloud/merchant/domain-grace). The proxy must apply it on both sides: the
// custom-domain host (send shoppers to the platform URL instead) and the platform host (stop
// redirecting to the domain, which would otherwise bounce between the two).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const src = readFileSync(path.join(import.meta.dirname, '..', 'proxy.ts'), 'utf8')

test('both store lookups load the subscriptions the rule needs', () => {
    const selects = src.match(/store_subscriptions\(plan, status, period_end\)/g) ?? []
    assert.equal(selects.length, 2)
})

test('the custom-domain host serves the store only while the domain is served', () => {
    const branch = src.slice(src.indexOf('Custom domain → resolve host to slug'), src.indexOf('── 3. Platform host'))
    assert.match(branch, /customDomainServed\(/)
    assert.match(branch, /storefrontUrl\(slug, null\)/)
})

test('the platform host redirects to the domain only while it is served', () => {
    const branch = src.slice(src.indexOf('── 3. Platform host'))
    assert.match(branch, /customDomainServed\(/)
    assert.match(branch, /store\.custom_domain && store\.domainServed && redirectsToCustomDomain/)
})
