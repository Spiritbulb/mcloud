import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isIntegrationProvider, parseIntegrationSave, MAX_FIELD_LENGTH } from './integration-config-logic'

test('the fields the payment settings form sends are accepted', () => {
    const r = parseIntegrationSave('mpesa', {
        enabled: true, mpesa_type: 'till', mpesa_till: '123456', darajaEnabled: true,
        consumerKey: 'k', consumerSecret: 's', passkey: 'p', shortcode: '174379',
    })
    assert.ok(r.ok)
    assert.equal(r.enabled, true)
    assert.equal(r.config.mpesa_till, '123456')
    assert.ok(!('enabled' in r.config)) // lives in is_active
})

test('a key the payment code does not read is refused', () => {
    assert.equal(parseIntegrationSave('mpesa', { platformStk: true }).ok, false)
    assert.equal(parseIntegrationSave('paypal', { darajaEnabled: true }).ok, false)
    assert.equal(parseIntegrationSave('mpesa', { __proto__: 'x', constructor: 'y' } as never).ok, false)
})

test('values must have the right type and size', () => {
    assert.equal(parseIntegrationSave('mpesa', { mpesa_till: 'x'.repeat(MAX_FIELD_LENGTH + 1) }).ok, false)
    assert.equal(parseIntegrationSave('mpesa', { mpesa_till: { a: 1 } }).ok, false)
    assert.equal(parseIntegrationSave('mpesa', { darajaEnabled: 'yes' }).ok, false)
    assert.equal(parseIntegrationSave('mpesa', { enabled: 'true' }).ok, false)
    const n = parseIntegrationSave('mpesa', { shortcode: 174379 })
    assert.ok(n.ok && n.config.shortcode === '174379')
})

test('leaving out enabled leaves the switch alone', () => {
    const r = parseIntegrationSave('mpesa', { mpesa_type: 'till' })
    assert.ok(r.ok && r.enabled === undefined)
})

test('only known providers', () => {
    assert.ok(isIntegrationProvider('mpesa'))
    assert.ok(!isIntegrationProvider('stripe'))
    assert.ok(!isIntegrationProvider('toString'))
})
