import test from 'node:test'
import assert from 'node:assert/strict'
import { showsComingSoon } from './store-gate-logic'

test('an open store shows its pages', () => {
    assert.equal(showsComingSoon(true, '/store/duka'), false)
    assert.equal(showsComingSoon(true, '/store/duka/shoes'), false)
})

test('a closed store shows coming soon on every page, on app.mcloud and on its own domain', () => {
    for (const p of ['/store/duka', '/store/duka/shoes', '/store/duka/cart', '/', '/products']) {
        assert.equal(showsComingSoon(false, p), true, p)
    }
})

test("the Editor's preview still shows a closed store, so the seller can build before opening", () => {
    assert.equal(showsComingSoon(false, '/store/duka/-preview'), false)
    assert.equal(showsComingSoon(false, '/-preview'), false)
    // A product whose slug merely starts with -preview is not the preview.
    assert.equal(showsComingSoon(false, '/store/duka/-preview-shoes'), true)
})

test('an unknown state is treated as open (the column defaults to open)', () => {
    assert.equal(showsComingSoon(null, '/store/duka'), false)
    assert.equal(showsComingSoon(undefined, '/store/duka'), false)
})
