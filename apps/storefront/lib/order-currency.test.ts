// Orders used to be recorded in KES whatever the store's currency, so a USD store's $50 order was
// charged KES 50 (2026-12-04 review). Owner's decision (2026-12-05): record the store's currency and
// let the payment rules convert for M-Pesa (@mcloud/merchant/payments toKes).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const src = readFileSync(path.join(import.meta.dirname, 'orders.ts'), 'utf8')

test('the order is recorded in the store\'s currency', () => {
    assert.doesNotMatch(src, /currency: 'KES'/)
    assert.match(src, /from\('stores'\)\s*\.select\('currency'\)\s*\.eq\('id', storeId\)/)
    assert.match(src, /currency: storeCurrency,/)
})
