// saveProduct used to leave variants removed in the editor in place, so they came back on reload and
// could still be bought; and a variant could be saved with a negative price (2026-12-04 review).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const src = readFileSync(path.join(import.meta.dirname, 'catalog-actions.ts'), 'utf8')
const save = src.slice(src.indexOf('export async function saveProduct'), src.indexOf('export async function deleteProduct'))

test('variants not kept by the editor are deleted, scoped to the product', () => {
    assert.match(save, /from\('product_variants'\)\.delete\(\)\.eq\('product_id', id\)/)
    assert.match(save, /\.not\('id', 'in', `\(\$\{keptIds\.join\(','\)\}\)`\)/)
})

test('a negative variant price is refused', () => {
    assert.match(save, /p !== null && p < 0/)
})
