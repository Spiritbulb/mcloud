import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

// Product and collection cards fade in as they scroll into view (.sf-animate-fadein). They
// used to start invisible and rely on an inline <script> in the All products and
// Collections templates to reveal them, so a page without one of those sections (a landing
// page with only Featured products) never showed its products at all. The reveal now
// belongs to LiquidHtml, which renders every Liquid page: one mechanism, on every page,
// re-armed whenever the HTML changes. And a card is hidden only once that reveal is armed,
// so when anything fails the products stay visible.
const root = path.resolve(import.meta.dirname)
const themes = path.resolve(root, '../../packages/liquid/themes')

function walk(dir: string, match: RegExp, out: string[] = []): string[] {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name)
        if (e.isDirectory()) walk(p, match, out)
        else if (match.test(e.name) && !/\.test\./.test(e.name)) out.push(p)
    }
    return out
}

test('no Liquid template reveals cards itself', () => {
    const offenders = walk(themes, /\.liquid$/)
        .filter((f) => /querySelectorAll\(\s*['"]\.sf-animate-fadein/.test(readFileSync(f, 'utf8')))
        .map((f) => path.relative(themes, f))
    assert.deepEqual(offenders, [], 'LiquidHtml reveals cards; a template script misses cards it was not next to')
})

test('a card is hidden only once the reveal is armed', () => {
    const css = readFileSync(path.join(root, 'app/(storefront)/store/[slug]/storefront.css'), 'utf8')
    const hiding = [...css.matchAll(/([^{}]*)\{[^}]*opacity:\s*0\s*;[^}]*\}/g)].map((m) => m[1].trim()).filter((s) => s.includes('sf-animate-fadein'))
    assert.ok(hiding.length > 0, 'the fade-in still hides cards before they reveal')
    for (const sel of hiding) assert.match(sel, /\[data-sf-reveal\]/, `"${sel}" hides cards even when nothing will reveal them`)
})

test('every store page renders Liquid HTML through LiquidHtml', () => {
    const files = walk(path.join(root, 'app/(storefront)'), /\.tsx$/)
    const raw = files
        .filter((f) => /data-liquid[^>]*dangerouslySetInnerHTML|dangerouslySetInnerHTML[^>]*data-liquid/.test(readFileSync(f, 'utf8')))
        .map((f) => path.relative(root, f))
    assert.deepEqual(raw, [], 'render <LiquidHtml html={…} /> so its cards are revealed')
    const users = files.filter((f) => readFileSync(f, 'utf8').includes('<LiquidHtml'))
    assert.ok(users.length >= 2, 'the home/page and product renders use LiquidHtml')
})
