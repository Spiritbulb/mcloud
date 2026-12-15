import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  orderIsPayable, stkPushWait, mpesaAmountDue, mpesaPaymentCovers, normalizeKenyanPhone,
  paypalAmounts, paypalCaptureMatches, centsToUsd, stkQueryOutcome, toKes, KES_TO_USD,
} from './payments.ts'

test('orderIsPayable: only pending, not-yet-completed orders', () => {
  assert.equal(orderIsPayable({ status: 'pending', metadata: {} }), true)
  assert.equal(orderIsPayable({ status: 'pending', metadata: { payment_status: 'pending' } }), true)
  assert.equal(orderIsPayable({ status: 'paid', metadata: {} }), false)
  assert.equal(orderIsPayable({ status: 'pending', metadata: { payment_status: 'completed' } }), false)
  assert.equal(orderIsPayable({ status: 'pending', metadata: null }), true)
})

test('M-PESA amount is the total rounded up and underpayment is rejected', () => {
  assert.equal(mpesaAmountDue(100, 'KES'), 100)
  assert.equal(mpesaAmountDue(100.2, 'KES'), 101)
  assert.equal(mpesaPaymentCovers(100, 100, 'KES'), true)
  assert.equal(mpesaPaymentCovers(101, 100.2, 'KES'), true)
  assert.equal(mpesaPaymentCovers(1, 10000, 'KES'), false)
  assert.equal(mpesaPaymentCovers(undefined, 100, 'KES'), false)
  assert.equal(mpesaPaymentCovers('abc', 100, 'KES'), false)
})

test('normalizeKenyanPhone', () => {
  assert.equal(normalizeKenyanPhone('0712345678'), '254712345678')
  assert.equal(normalizeKenyanPhone('0112345678'), '254112345678')
  assert.equal(normalizeKenyanPhone('+254 712 345 678'), '254712345678')
  assert.equal(normalizeKenyanPhone('254712345678'), '254712345678')
  assert.equal(normalizeKenyanPhone('0212345678'), null)
  assert.equal(normalizeKenyanPhone('12345'), null)
  assert.equal(normalizeKenyanPhone(undefined), null)
})

test('paypalAmounts prices from lines, includes shipping, ignores nothing client-side', () => {
  const a = paypalAmounts([{ title: 'A', price: 1000, quantity: 2 }, { title: 'B', price: 500, quantity: 1 }], 300, 'KES')
  assert.equal(a.lines[0].unitCents, 770)
  assert.equal(a.itemCents, 770 * 2 + 385)
  assert.equal(a.shippingCents, 231)
  assert.equal(a.totalCents, a.itemCents + a.shippingCents)
  assert.equal(centsToUsd(a.totalCents), '21.56')
  // a quantity of 0 or junk is floored to 1, never free
  assert.equal(paypalAmounts([{ title: 'A', price: 1000, quantity: 0 }], 0, 'KES').itemCents, 770)
})

test('paypalCaptureMatches compares in cents', () => {
  assert.equal(paypalCaptureMatches('21.56', 2156), true)
  assert.equal(paypalCaptureMatches('0.01', 2156), false)
  assert.equal(paypalCaptureMatches(undefined, 2156), false)
})

test('stkQueryOutcome: only an explicit ResultCode 0 for our request id is paid', () => {
  const ok = { ResponseCode: '0', ResultCode: '0', CheckoutRequestID: 'ws_CO_1' }
  assert.equal(stkQueryOutcome(ok, 'ws_CO_1'), 'paid')
  assert.equal(stkQueryOutcome({ ...ok, ResultCode: 0 }, 'ws_CO_1'), 'paid')
  // cancelled, timed out, wrong PIN, insufficient funds
  for (const code of ['1032', '1037', '2001', '1']) {
    assert.equal(stkQueryOutcome({ ...ok, ResultCode: code }, 'ws_CO_1'), 'failed')
  }
})

test('stkQueryOutcome: anything unclear is pending, never paid', () => {
  // still processing: Daraja answers with an error body and no ResultCode
  assert.equal(stkQueryOutcome({ errorCode: '500.001.1001', errorMessage: 'The transaction is being processed' }, 'ws_CO_1'), 'pending')
  assert.equal(stkQueryOutcome({ ResponseCode: '0' }, 'ws_CO_1'), 'pending')
  assert.equal(stkQueryOutcome({ ResponseCode: '1', ResultCode: '0' }, 'ws_CO_1'), 'pending')
  // an answer about some other transaction must not settle this one
  assert.equal(stkQueryOutcome({ ResponseCode: '0', ResultCode: '0', CheckoutRequestID: 'ws_CO_2' }, 'ws_CO_1'), 'pending')
  for (const bad of [null, undefined, 'ok', 0, [], { ResultCode: '0' }]) {
    assert.equal(stkQueryOutcome(bad, 'ws_CO_1'), 'pending')
  }
})

// Orders are recorded in the store's currency (owner's decision, 2026-12-05: convert for M-Pesa).
// 23 live stores are USD; before, a $50 order was charged KES 50 by M-Pesa and $0.39 by PayPal.
test('toKes converts USD at the one platform rate and refuses other currencies', () => {
  assert.equal(KES_TO_USD, 0.0077)
  assert.equal(toKes(100, 'KES'), 100)
  assert.equal(Math.round(toKes(50, 'USD')! * 100) / 100, 6493.51)
  assert.equal(toKes(50, 'usd') !== null, true)
  assert.equal(toKes(50, 'EUR'), null)
  assert.equal(toKes(50, null), null)
})

test('M-Pesa charges a USD order its KES equivalent, rounded up', () => {
  assert.equal(mpesaAmountDue(50, 'USD'), 6494)
  assert.equal(mpesaPaymentCovers(6494, 50, 'USD'), true)
  assert.equal(mpesaPaymentCovers(50, 50, 'USD'), false)
  assert.equal(mpesaAmountDue(50, 'EUR'), null)
  assert.equal(mpesaPaymentCovers(1e9, 50, 'EUR'), false)
})

test('PayPal charges a USD order its own amount', () => {
  const a = paypalAmounts([{ title: 'A', price: 50, quantity: 2 }], 5, 'USD')
  assert.equal(a.lines[0].unitCents, 5000)
  assert.equal(a.totalCents, 10500)
})

test('a second M-PESA prompt waits while one was just sent or is being sent (SPI-10)', () => {
  const now = Date.parse('2026-12-16T00:00:00Z')
  const ago = (ms: number) => new Date(now - ms).toISOString()
  assert.equal(stkPushWait({}, now), null)
  assert.equal(stkPushWait(null, now), null)
  // Sent 20 s ago (Daraja or PalPluss): wait.
  assert.equal(stkPushWait({ daraja_pushed_at: ago(20_000) }, now), 'sent')
  assert.equal(stkPushWait({ palpluss_pushed_at: ago(59_000) }, now), 'sent')
  // A minute later the shopper may be prompted again (timed out, cancelled on the phone).
  assert.equal(stkPushWait({ daraja_pushed_at: ago(61_000) }, now), null)
  // Another tap is sending one right now: wait, so the phone gets one prompt, not two.
  assert.equal(stkPushWait({ stk_claimed_at: ago(2_000) }, now), 'sending')
  // A claim left behind by a request that died does not block for long.
  assert.equal(stkPushWait({ stk_claimed_at: ago(31_000) }, now), null)
  assert.equal(stkPushWait({ stk_claimed_at: null, daraja_pushed_at: 'garbage' }, now), null)
})
