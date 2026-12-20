// apps/storefront/app/api/store/_route-ratelimit.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { orderLookupBlocked, recordOrderLookupMiss, allowCredentialTest, allowShopperCode, shopperVerifyBlocked, recordShopperVerifyMiss, guestOrderBlocked, recordGuestOrder } from './_route-ratelimit.ts'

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

test('shopper codes: 5 per email per window, other emails unaffected', () => {
  const ip = `10.1.0.${Date.now() % 250}-d`
  for (let i = 0; i < 5; i++) assert.equal(allowShopperCode(ip, 'a@x.co'), true)
  assert.equal(allowShopperCode(ip, 'a@x.co'), false)
  assert.equal(allowShopperCode(ip, 'b@x.co'), true)
})

test('shopper codes: the 21st send from one IP across emails is refused', () => {
  const ip = `10.1.1.${Date.now() % 250}-e`
  for (let i = 0; i < 20; i++) assert.equal(allowShopperCode(ip, `u${i}-${ip}@x.co`), true)
  assert.equal(allowShopperCode(ip, `u21-${ip}@x.co`), false)
})

test('shopper verify is blocked after 30 misses from an IP', () => {
  const ip = `10.1.2.${Date.now() % 250}-f`
  for (let i = 0; i < 30; i++) {
    assert.equal(shopperVerifyBlocked(ip), false)
    recordShopperVerifyMiss(ip)
  }
  assert.equal(shopperVerifyBlocked(ip), true)
  assert.equal(shopperVerifyBlocked(`${ip}-other`), false)
})

test('guest checkout is blocked after 20 new guest orders from an IP', () => {
  const ip = `10.1.3.${Date.now() % 250}-g`
  for (let i = 0; i < 20; i++) {
    assert.equal(guestOrderBlocked(ip), false)
    recordGuestOrder(ip)
  }
  assert.equal(guestOrderBlocked(ip), true)
  assert.equal(guestOrderBlocked(`${ip}-other`), false)
})
