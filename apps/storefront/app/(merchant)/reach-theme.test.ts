// The store dashboard's Market day look: every text/background token pair meets WCAG AA (4.5:1),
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
    ['muted-foreground', 'sidebar'], ['muted-foreground', 'muted'],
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
assert.deepEqual(light.background, [251, 246, 236], 'cream background')
assert.deepEqual(light.primary, [31, 90, 58], 'deep green primary')
assert.deepEqual(light.sidebar, [243, 234, 216])

// Tokens sit on :root and .dark only: Radix dialogs and menus portal to <body>, outside any wrapper.
const selectors = [...reach.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{[^{}]*--[a-z-]+\s*:/g)].map((m) => m[1].trim())
for (const s of selectors) assert.ok(s === ':root' || s === '.dark', `tokens only on :root/.dark, found "${s}"`)

// globals.css sets h1/h2 in Lora; the dashboard overrides them so headings are Nunito like the rest.
assert.match(reach, /h1,\s*h2\s*\{[^}]*--font-nunito/, 'h1/h2 use Nunito, not globals\' serif')

console.log('reach-theme.test.ts OK')
