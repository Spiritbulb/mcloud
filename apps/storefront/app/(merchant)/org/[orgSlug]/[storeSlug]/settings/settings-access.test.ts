import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Settings pages read the store with the service-role client and trust the layout to have checked
// access. The layout hands the page to SettingsShell, a client component, and anything passed to a
// client component is serialized into the response even if it is never rendered. So the layout
// must drop the page when access failed, not leave that to the shell's error screen.
test('the settings layout does not pass the page through when access failed', () => {
    const dir = path.dirname(fileURLToPath(import.meta.url))
    const src = readFileSync(path.join(dir, 'layout.tsx'), 'utf8')
    assert.match(src, /\{initialError \|\| !initialStore \? null : children\}/)
    assert.doesNotMatch(src, /^\s*\{children\}\s*$/m)
})

// Next does not re-run a layout on client navigation between the pages under it, so the layout's
// check alone does not protect a page. Every page that takes params checks access itself, first.
test('every settings page calls requireSettingsAccess before anything else', () => {
    const dir = path.dirname(fileURLToPath(import.meta.url))
    const pages: string[] = []
    const walk = (d: string) => {
        for (const e of readdirSync(d, { withFileTypes: true })) {
            const p = path.join(d, e.name)
            if (e.isDirectory()) walk(p)
            else if (e.name === 'page.tsx') pages.push(p)
        }
    }
    walk(dir)
    assert.ok(pages.length > 15)
    for (const p of pages) {
        const src = readFileSync(p, 'utf8')
        const rel = path.relative(dir, p)
        // A page with no params reads no store (e.g. the notifications upsell).
        if (!/params/.test(src)) continue
        const body = src.slice(src.search(/export default (async )?function/))
        const firstAwait = body.search(/\bawait\b/)
        assert.ok(firstAwait >= 0, rel)
        assert.ok(body.slice(firstAwait).startsWith('await requireSettingsAccess(params)'), `${rel} must call requireSettingsAccess(params) first`)
    }
})
