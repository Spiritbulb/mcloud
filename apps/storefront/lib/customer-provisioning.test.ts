// A signed-in shopper's session is shared by every store on the platform host, and every store
// page reads the wishlist. If that read created a customer row, the shopper's email would land in
// the Customers list of every shop they merely looked at (found in the 2026-12-04 review).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const read = (p: string) => readFileSync(path.join(import.meta.dirname, '..', p), 'utf8')

function handler(src: string, method: string): string {
    const start = src.indexOf(`export async function ${method}(`)
    assert.ok(start !== -1, `${method} not found`)
    const next = src.indexOf('\nexport ', start + 1)
    return src.slice(start, next === -1 ? undefined : next)
}

for (const [file, method] of [
    ['app/api/store/[slug]/wishlist/route.ts', 'GET'],
    ['app/api/store/[slug]/orders/[orderNumber]/route.ts', 'GET'],
] as const) {
    test(`${file} ${method} looks the customer up without creating one`, () => {
        const body = handler(read(file), method)
        assert.match(body, /getStoreCustomer\(storeId, \{ create: false \}\)/)
    })
}

test('getStoreCustomer only inserts when asked to create', () => {
    const src = read('lib/customer-auth.ts')
    const fn = src.slice(src.indexOf('export async function getStoreCustomer'))
    const insert = fn.indexOf('.insert(')
    const guard = fn.search(/if \(!create\) return null/)
    assert.ok(insert !== -1 && guard !== -1 && guard < insert, 'insert must sit behind the create option')
})
