// The store dashboard's plain white-and-grey look: every text/background token pair meets WCAG AA (4.5:1),
// in light and dark. reach-theme.css overrides globals.css (a copy of web's), so a token it leaves
// out falls back to globals'.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { contrastRatio, parseTokens } from '../../lib/contrast'

const read = (f: string) => readFileSync(fileURLToPath(new URL(f, import.meta.url)), 'utf8')
const reach = read('./reach-theme.css')
const globals = read('./globals.css')

const PAIRS: [string, string][] = [
    ['foreground', 'background'], ['foreground', 'card'], ['card-foreground', 'card'],
    ['popover-foreground', 'popover'], ['muted-foreground', 'background'], ['muted-foreground', 'card'],
    ['primary-foreground', 'primary'], ['brand-foreground', 'brand'], ['secondary-foreground', 'secondary'],
    ['accent-foreground', 'accent'], ['brand-container-foreground', 'brand-container'],
    ['sidebar-foreground', 'sidebar'], ['destructive-foreground', 'destructive'], ['foreground', 'muted'],
    ['muted-foreground', 'sidebar'], ['muted-foreground', 'muted'], ['highlight-foreground', 'highlight'],
]

for (const sel of [':root', '.dark'] as const) {
    const t = { ...parseTokens(globals, sel), ...parseTokens(reach, sel) }
    for (const [fg, bg] of PAIRS) {
        assert.ok(t[fg] && t[bg], `${sel} has --${fg} and --${bg}`)
        const r = contrastRatio(t[fg], t[bg])
        assert.ok(r >= 4.5, `${sel} --${fg} on --${bg} is ${r.toFixed(2)}:1, needs 4.5`)
    }
}

const light = parseTokens(reach, ':root')
assert.deepEqual(light.background, [246, 246, 247], 'light neutral grey page')
assert.deepEqual(light.card, [255, 255, 255], 'white cards')
assert.deepEqual(light.primary, [31, 90, 58], 'deep green primary')
// Backgrounds carry no hue: the page, sidebar, muted and selected-item greys are neutral (r, g, b within 8).
const dark = parseTokens(reach, '.dark')
for (const [sel, t] of [[':root', light], ['.dark', dark]] as const) {
    for (const k of ['background', 'card', 'sidebar', 'muted', 'accent', 'nav-hover-bg']) {
        const v = t[k]
        assert.ok(v && Math.max(...v) - Math.min(...v) <= 8, `${sel} --${k} is a neutral grey, got ${v}`)
    }
}
// Marigold is only the highlight, never the selected nav item.
assert.notDeepEqual(light.accent, light.highlight)

// Tokens sit on :root and .dark only: Radix dialogs and menus portal to <body>, outside any wrapper.
const selectors = [...reach.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{[^{}]*--[a-z-]+\s*:/g)].map((m) => m[1].trim())
for (const s of selectors) assert.ok(s === ':root' || s === '.dark', `tokens only on :root/.dark, found "${s}"`)

// The dashboard reads at 110% from the sidebar's breakpoint up (the kit sizes in rem, so everything
// follows the root); phones stay at the browser's size, where 110% made everything too big.
assert.match(reach, /@media\s*\(min-width:\s*768px\)\s*\{\s*html\s*\{[^}]*font-size:\s*110%/, 'root 110% from 768px up')
assert.doesNotMatch(reach.replace(/@media[^{]*\{\s*html\s*\{[^}]*\}\s*\}/g, ''), /html\s*\{[^}]*font-size/, 'no unconditional root font size')

// globals.css sets h1/h2 in Lora; the dashboard overrides them so headings are Nunito like the rest.
assert.match(reach, /h1,\s*h2\s*\{[^}]*--font-nunito/, 'h1/h2 use Nunito, not globals\' serif')

console.log('reach-theme.test.ts OK')
