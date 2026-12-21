import test from 'node:test'
import assert from 'node:assert/strict'
import { redirectsToCustomDomain, storeLinkBase } from './host'

test('a store with a custom domain is redirected off the platform host', () => {
    assert.equal(redirectsToCustomDomain('app.mcloud.co.ke', 'shop.example.com', '/'), true)
    assert.equal(redirectsToCustomDomain('app.mcloud.co.ke', 'shop.example.com', '/cart'), true)
})

test('the Editor preview stays on the platform host so the Editor can frame it', () => {
    assert.equal(redirectsToCustomDomain('app.mcloud.co.ke', 'shop.example.com', '/-preview'), false)
    // Only the exact segment: a product slug that merely starts with it still redirects.
    assert.equal(redirectsToCustomDomain('app.mcloud.co.ke', 'shop.example.com', '/-previewer'), true)
})

test('no custom domain, or local dev, never redirects', () => {
    assert.equal(redirectsToCustomDomain('app.mcloud.co.ke', null, '/'), false)
    assert.equal(redirectsToCustomDomain('localhost:3001', 'shop.example.com', '/'), false)
})

test('staging never sends a store to its custom domain, which is the live site', () => {
    assert.equal(redirectsToCustomDomain('staging-app.mcloud.co.ke', 'shop.example.com', '/', 'staging'), false)
    assert.equal(redirectsToCustomDomain('app.mcloud.co.ke', 'shop.example.com', '/', undefined), true)
})

test('a store served on its own domain renders bare links; everything else keeps /store/<slug>', () => {
    const live = { slug: 'spiritb', customDomain: 'shop.example.com', domainServed: true, deployEnv: 'production', nodeEnv: 'production' }
    assert.equal(storeLinkBase(live), '')
    assert.equal(storeLinkBase({ ...live, customDomain: null }), '/store/spiritb')
    // Plan ended past the grace: the domain is no longer served, the platform host is.
    assert.equal(storeLinkBase({ ...live, domainServed: false }), '/store/spiritb')
    // The Editor frames the preview from the platform host.
    assert.equal(storeLinkBase({ ...live, preview: true }), '/store/spiritb')
    // Staging and local builds serve the store on the platform host.
    assert.equal(storeLinkBase({ ...live, deployEnv: 'staging' }), '/store/spiritb')
    assert.equal(storeLinkBase({ ...live, nodeEnv: 'development' }), '/store/spiritb')
})
