import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// The store wears colour schemes, not a colour mode: one rule re-derives every token
// wherever a scheme is worn, and nothing switches on the visitor's device any more.
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')
const css = read('../app/(storefront)/store/[slug]/storefront.css')
const layout = read('../app/(storefront)/store/[slug]/layout.tsx')
const wrapper = read('../components/store/layout-wrapper.tsx')

assert.ok(!css.includes('data-sf-mode'), 'storefront.css has no colour mode rules')
assert.ok(!css.includes('prefers-color-scheme'), 'nothing follows the visitor\'s device')
const schemeRule = css.split('}').find((r) => /(^|\n)\s*\[data-sf-scheme\]\s*\{/.test(r))
assert.ok(schemeRule, 'a [data-sf-scheme] rule exists')
assert.match(schemeRule, /--sf-border:/, 'it re-derives the border')
assert.match(schemeRule, /background-color:\s*var\(--sf-background\)/, 'it paints the scheme background')
const btn = css.split('}').find((r) => /\.sf-btn-primary\s*\{/.test(r))
assert.match(btn ?? '', /color:\s*var\(--sf-on-primary\)/, 'button text is its own job')
const heading = css.split('}').find((r) => /\.sf-heading\s*\{/.test(r))
assert.match(heading ?? '', /color:\s*var\(--sf-heading\)/, 'headings are their own job')
assert.ok(/\.sf-nav\[data-sf-tone="dark"\][^{]*\.sf-logo--dark/.test(css), 'a dark header shows the dark logo')

assert.ok(!layout.includes("'--sf-primary': theme."), 'colours are not inlined on the root any more')
assert.ok(layout.includes('schemeCss('), 'the layout writes the scheme stylesheet')
assert.ok(!wrapper.includes('data-sf-mode'), 'the root has no colour mode')

console.log('scheme-css.test.ts OK')
