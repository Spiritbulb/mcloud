// Checkout used to sell products the merchant had hidden and options they had switched off
// (2026-12-04 review). It now prices only active rows; a variant must also belong to the line's
// product, which is itself looked up in this store.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const src = readFileSync(path.join(import.meta.dirname, '..', 'app', 'api', 'store', '[slug]', 'checkout', 'route.ts'), 'utf8')

test('only active products of this store are priced', () => {
    assert.match(src, /\.from\('products'\)[\s\S]{0,120}\.eq\('store_id', storeId\)\s*\.eq\('is_active', true\)/)
})

test('switched-off variants are not priced', () => {
    assert.match(src, /\.from\('product_variants'\)[\s\S]{0,120}\.not\('is_active', 'is', false\)/)
})

test('a variant must belong to the line\'s product', () => {
    assert.match(src, /variant\.product_id !== product\.id/)
})
