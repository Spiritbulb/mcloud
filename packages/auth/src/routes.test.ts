// sanitizeRelativePath guards every returnTo/next redirect in web and the storefront. Browsers
// strip ASCII tab and newline from URLs, so "/\t/evil.com" navigates to https://evil.com/
// (found in the 2026-12-04 review).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sanitizeRelativePath } from './routes'

const FALLBACK = '/home'
const ORIGIN = 'https://shop.example'

for (const [name, value] of [
    ['a raw tab', '/\t/evil.com'],
    ['a raw newline', '/\n/evil.com'],
    ['a raw carriage return', '/\r/evil.com'],
    ['an encoded tab', '/%09/evil.com'],
    ['an encoded newline', '/%0A/evil.com'],
    ['a leading tab', '\t//evil.com'],
] as const) {
    test(`rejects ${name}`, () => {
        assert.equal(sanitizeRelativePath(value, FALLBACK), FALLBACK)
    })
}

test('anything it accepts stays on the same origin', () => {
    for (const v of ['/a', '/org/x?y=1#z', '/%2e%2e/x', '/\t/evil.com', '/%09/evil.com', '/ /evil.com']) {
        const out = sanitizeRelativePath(v, FALLBACK)
        assert.equal(new URL(out, ORIGIN).origin, ORIGIN, `${JSON.stringify(v)} -> ${out}`)
    }
})

test('still accepts ordinary paths', () => {
    assert.equal(sanitizeRelativePath('/store/x/account?tab=orders', FALLBACK), '/store/x/account?tab=orders')
})
