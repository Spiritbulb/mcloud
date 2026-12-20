// Theme links go through useStoreHref(). A hard-coded `/store/${slug}/…` path works on the platform
// host but not on a store's custom domain, where store pages live at the root (`/products`, not
// `/store/<slug>/products`).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

const dir = path.join(import.meta.dirname, 'classic')

test('no classic theme component builds a /store/<slug> page link by hand', () => {
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.tsx'))) {
        const src = readFileSync(path.join(dir, file), 'utf8')
        // `${apiBaseUrl}/store/…` is an API call (/api/store/…), not a page link, so only a
        // template literal that STARTS with /store/ is a page link.
        assert.doesNotMatch(src, /`\/store\/\$\{/, `${file} links to /store/<slug>; use useStoreHref()`)
    }
})
