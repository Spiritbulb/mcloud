import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cartNeedsZone, cartShippingLabel, chosenZoneId, initialZoneId, zoneProblem, zoneStorageKey } from './delivery-zones-logic'

test('initialZoneId preselects only when there is nothing to choose between', () => {
    assert.equal(initialZoneId([]), null)
    assert.equal(initialZoneId([{ id: 'a', available: true }]), 'a')
    assert.equal(initialZoneId([{ id: 'a', available: true }, { id: 'b', available: false }]), 'a')
    // several available zones: the shopper must choose, nothing is picked for them
    assert.equal(initialZoneId([{ id: 'a', available: true }, { id: 'b', available: true }]), null)
    assert.equal(initialZoneId([{ id: 'a', available: false }]), null)
})

test('the cart only says Free when the store has no delivery zones', () => {
    assert.equal(cartShippingLabel(true), 'Choose a location')
    assert.equal(cartShippingLabel(false), 'Free')
    assert.equal(cartShippingLabel(undefined), 'Free')
})

test('once a location is chosen the cart shows its rate', () => {
    assert.equal(cartShippingLabel(true, 'KSh 150.00'), 'KSh 150.00')
})

test('the remembered location is per store', () => {
    assert.equal(zoneStorageKey('spiritb'), 'sf-delivery-zone:spiritb')
})

const zones = [{ id: 'a', available: true }, { id: 'b', available: true }, { id: 'c', available: false }]

test('a remembered location that is still available is kept', () => {
    assert.equal(chosenZoneId(zones, 'b'), 'b')
})

test('a remembered location that was switched off or removed is dropped', () => {
    assert.equal(chosenZoneId(zones, 'c'), null)
    assert.equal(chosenZoneId(zones, 'gone'), null)
    assert.equal(chosenZoneId(zones, null), null)
})

test('a store with one available location has it chosen, whatever was remembered', () => {
    assert.equal(chosenZoneId([{ id: 'a', available: true }, { id: 'c', available: false }], 'c'), 'a')
})

test('a blank or invalid rate is rejected, an explicit 0 is free on purpose', () => {
    assert.equal(zoneProblem([{ location_name: 'Nairobi', rate: 0, available: true }]), null)
    assert.equal(zoneProblem([{ location_name: 'Nairobi', rate: '380', available: true }]), null)
    assert.match(zoneProblem([{ location_name: 'Nairobi', rate: null, available: true }]) ?? '', /Set a rate for Nairobi/)
    assert.match(zoneProblem([{ location_name: 'Nairobi', rate: '', available: true }]) ?? '', /Set a rate/)
    assert.match(zoneProblem([{ location_name: 'Nairobi', rate: undefined }]) ?? '', /Set a rate/)
    assert.match(zoneProblem([{ location_name: 'Nairobi', rate: -5, available: true }]) ?? '', /Set a rate/)
    assert.match(zoneProblem([{ location_name: 'Nairobi', rate: Number.NaN, available: true }]) ?? '', /Set a rate/)
})

test('a zone that is switched off needs no rate, but every zone needs a name', () => {
    assert.equal(zoneProblem([{ location_name: 'Mombasa', rate: null, available: false }]), null)
    assert.match(zoneProblem([{ location_name: '  ', rate: 100, available: true }]) ?? '', /location name/)
    assert.match(zoneProblem([{ rate: 100, available: true }]) ?? '', /location name/)
})

test('the cart waits for a location only when one can be chosen', () => {
    assert.equal(cartNeedsZone([{ id: 'a', available: true }, { id: 'b', available: true }], null), true)
    assert.equal(cartNeedsZone([{ id: 'a', available: true }, { id: 'b', available: true }], 'a'), false)
    assert.equal(cartNeedsZone([{ id: 'a', available: false }, { id: 'b', available: false }], null), false)
    assert.equal(cartNeedsZone([], null), false)
})
