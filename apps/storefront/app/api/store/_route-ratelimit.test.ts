// apps/storefront/app/api/store/_route-ratelimit.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { orderLookupBlocked, recordOrderLookupMiss, allowCredentialTest } from './_route-ratelimit.ts'

test('order lookups are open until an IP has missed 30 times', () => {
  const ip = `10.0.0.${Date.now() % 250}-a`
  for (let i = 0; i < 30; i++) {
    assert.equal(orderLookupBlocked(ip), false)
    recordOrderLookupMiss(ip)
  }
  assert.equal(orderLookupBlocked(ip), true)
})

test('misses from one IP do not block another', () => {
  const ip = `10.0.1.${Date.now() % 250}-b`
  for (let i = 0; i < 40; i++) recordOrderLookupMiss(ip)
  assert.equal(orderLookupBlocked(ip), true)
  assert.equal(orderLookupBlocked(`${ip}-other`), false)
})

test('found orders never count, so a shared IP with real shoppers stays open', () => {
  const ip = `10.0.2.${Date.now() % 250}-c`
  for (let i = 0; i < 500; i++) assert.equal(orderLookupBlocked(ip), false)
})

test('credential tests allow 10 per user and store, then block', () => {
  const user = `user-${Date.now()}`
  for (let i = 0; i < 10; i++) assert.equal(allowCredentialTest(user, 'store-1'), true)
  assert.equal(allowCredentialTest(user, 'store-1'), false)
  assert.equal(allowCredentialTest(user, 'store-2'), true)
  assert.equal(allowCredentialTest(`${user}-x`, 'store-1'), true)
})
