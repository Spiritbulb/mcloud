import assert from 'node:assert/strict'
import {
  GENERATED_IDS, JOBS, MAX_SCHEMES, contrastRatio, generateSchemes, parseColorSystem, readabilityIssues,
  readableFix, resolveScheme, schemeAttrs, schemeCss, toneOf,
  type ColorSystem, type Palette,
} from './color-logic'

const palette: Palette = { light: '#fff8f0', soft: '#f6e3ef', accent: '#ff4f8b', dark: '#3b1f4a', ink: '#16101c' }
const sys = (): ColorSystem => ({ version: 1, palette, schemes: generateSchemes(palette), page: 'light' })

// ── generate ──
{
  const schemes = generateSchemes(palette)
  assert.deepEqual(schemes.map((s) => s.id), ['light', 'soft', 'accent', 'dark', 'ink'])
  assert.deepEqual(GENERATED_IDS, ['light', 'soft', 'accent', 'dark', 'ink'])
  const by = Object.fromEntries(schemes.map((s) => [s.id, s]))
  assert.deepEqual(by.light.jobs.background, { palette: 'light' })
  assert.deepEqual(by.light.jobs.button, { palette: 'dark' })
  assert.deepEqual(by.dark.jobs.text, { palette: 'light' })
  assert.deepEqual(by.ink.jobs.buttonText, { palette: 'ink' })
  for (const s of schemes) assert.deepEqual(Object.keys(s.jobs).sort(), [...JOBS].sort(), `${s.id} has all six jobs`)
}

// ── generate with duplicate palette colours ──
{
  const dup: Palette = { light: '#ffffff', soft: '#f5f5f5', accent: '#000000', dark: '#000000', ink: '#000000' }
  const s: ColorSystem = { version: 1, palette: dup, schemes: generateSchemes(dup), page: 'light' }
  assert.equal(s.schemes.length, 5)
  assert.equal(resolveScheme(s, 'accent').colors.text, '#ffffff', 'text on a black accent resolves to white')
}

// ── contrast ──
assert.equal(Math.round(contrastRatio('#000000', '#ffffff')), 21)
{
  const r = contrastRatio('#777777', '#ffffff')
  assert.ok(r > 4.4 && r < 4.5, `#777 on white is just under 4.5 (got ${r})`)
}
assert.equal(toneOf('#0a0a0a'), 'dark')
assert.equal(toneOf('#fff8f0'), 'light')

// ── resolve unknown id falls back to light ──
assert.equal(resolveScheme(sys(), 'gone').id, 'light')
assert.equal(resolveScheme(sys(), undefined).id, 'light')
assert.equal(resolveScheme(sys(), 'dark').colors.background, '#3b1f4a')

// ── readability ──
{
  const s = sys()
  const accent = s.schemes.find((x) => x.id === 'accent')!
  accent.jobs.background = { palette: 'accent' }
  accent.jobs.text = { hex: '#ffd1e1' }
  const issues = readabilityIssues(resolveScheme(s, 'accent').colors)
  const text = issues.find((i) => i.job === 'text')
  assert.ok(text, 'pale pink on hot pink is flagged')
  assert.equal(text.target, 4.5)
  assert.deepEqual(readableFix(s, 'accent', 'text'), { palette: 'ink' })
  assert.deepEqual(readabilityIssues(resolveScheme(s, 'light').colors), [], 'the generated light scheme reads fine')
}

// ── parse rejects ──
{
  const good = () => JSON.parse(JSON.stringify(sys()))
  const bad: unknown[] = [null, 'x', 42, []]
  const inject = good(); inject.palette.light = '#fff;}body{color:red'; bad.push(inject)
  const many = good(); many.schemes = Array.from({ length: MAX_SCHEMES + 1 }, (_, i) => ({ ...many.schemes[0], id: `s${i}` })); bad.push(many)
  const dupe = good(); dupe.schemes.push({ ...dupe.schemes[0] }); bad.push(dupe)
  const badId = good(); badId.schemes[1].id = 'Bad Id'; bad.push(badId)
  const teal = good(); teal.schemes[0].jobs.text = { palette: 'teal' }; bad.push(teal)
  const extra = good(); extra.evil = 1; bad.push(extra)
  const missingJob = good(); delete missingJob.schemes[0].jobs.accent; bad.push(missingJob)
  const noName = good(); noName.schemes[0].name = ''; bad.push(noName)
  for (const [i, b] of bad.entries()) assert.equal(parseColorSystem(b), null, `case ${i} is rejected`)
}

// ── parse accepts and normalises ──
{
  const raw = JSON.parse(JSON.stringify(sys()))
  raw.palette.light = '#FFF'
  const parsed = parseColorSystem(raw)
  assert.ok(parsed)
  assert.equal(parsed.palette.light, '#ffffff')
  const clean = sys()
  assert.deepEqual(parseColorSystem(JSON.parse(JSON.stringify(clean))), clean, 'a valid system round-trips')
  const withHeader = { ...JSON.parse(JSON.stringify(clean)), header: 'ink', footer: 'dark' }
  assert.equal(parseColorSystem(withHeader)?.header, 'ink')
  // A reference to a scheme that is not there (hand-edited JSON) falls back for that part
  // alone, instead of throwing away every saved colour.
  const dangling = { ...JSON.parse(JSON.stringify(clean)), page: 'missing', header: 'gone', footer: { evil: 1 } }
  const fixed = parseColorSystem(dangling)
  assert.ok(fixed, 'still parses')
  assert.equal(fixed.page, 'light', 'the page falls back to Light')
  assert.equal(fixed.header, undefined, 'the header falls back to its layout default')
  assert.equal(fixed.footer, undefined)
  assert.deepEqual(fixed.palette, clean.palette, 'the colours are kept')
}

// ── css ──
{
  const css = schemeCss(sys())
  assert.ok(css.includes('[data-sf-scheme="dark"]{--sf-background:#3b1f4a;'), css.slice(0, 200))
  assert.ok(!css.includes('<'), 'no markup')
  for (const rule of css.split('}').filter(Boolean)) {
    assert.match(rule, /^\[data-sf-scheme="[a-z0-9-]+"\]\{(--sf-[a-z-]+:#[0-9a-f]{6};)+$/, `rule shape: ${rule}`)
  }
}

// ── attrs ──
assert.deepEqual(schemeAttrs(sys(), 'ink'), { 'data-sf-scheme': 'ink', 'data-sf-tone': 'dark' })
assert.deepEqual(schemeAttrs(sys(), 'nope'), { 'data-sf-scheme': 'light', 'data-sf-tone': 'light' })

console.log('color-logic.test.ts OK')

// ── same system, whatever the key order ──
import { sameColorSystem } from './color-logic'
{
  const a = generateSchemes({ light: '#ffffff', soft: '#f4f4f5', accent: '#c9a96e', dark: '#1c2228', ink: '#1c2228' })
  const sys = { version: 1, palette: { light: '#ffffff', soft: '#f4f4f5', accent: '#c9a96e', dark: '#1c2228', ink: '#1c2228' }, schemes: a, page: 'light' }
  const shuffled = { page: 'light', schemes: a.map((s) => ({ jobs: Object.fromEntries(Object.entries(s.jobs).reverse()), name: s.name, id: s.id })),
    palette: Object.fromEntries(Object.entries(sys.palette).reverse()), version: 1 }
  assert.ok(sameColorSystem(sys, shuffled), 'key order does not matter')
  assert.ok(sameColorSystem(sys, { ...sys, palette: { ...sys.palette, light: '#FFF' } }), 'hex spelling does not matter')
  assert.ok(!sameColorSystem(sys, { ...sys, page: 'ink' }), 'a different page scheme differs')
  assert.ok(!sameColorSystem(sys, { ...sys, schemes: [...a].reverse() }), 'scheme order counts')
  assert.ok(!sameColorSystem(sys, null) && !sameColorSystem(null, null), 'an invalid value is never the same')
}
console.log('color-logic.test.ts: sameColorSystem passed')

// ── the Editor preview's draft schemes ──
import { draftSchemesParam, withDraftSchemes } from './color-logic'
{
  const saved = sys()
  const draft = { ...saved, page: 'ink', schemes: [...saved.schemes, { id: 'scheme-1', name: 'Banner', jobs: saved.schemes[0].jobs }] }
  assert.equal(draftSchemesParam(saved, saved), null, 'nothing to send when ids and page match')
  assert.equal(draftSchemesParam(saved, { ...saved, palette: { ...saved.palette, accent: '#000000' } }), null,
    'a colour edit never reloads the preview (it is posted live)')
  const p = draftSchemesParam(saved, draft)!
  assert.deepEqual(p, { page: 'ink', ids: ['scheme-1'] })
  const previewed = withDraftSchemes(saved, p)
  assert.equal(previewed.page, 'ink')
  assert.ok(previewed.schemes.some((s) => s.id === 'scheme-1'), 'a new id renders on its section')
  assert.ok(parseColorSystem(previewed), 'still a valid system')
  // Hostile or broken input never escapes: bad ids dropped, unknown page ignored, capped at the limit.
  const hostile = withDraftSchemes(saved, { page: 'nope', ids: ['"><x', 'ok-1', ...Array.from({ length: 40 }, (_, i) => `x${i}`)] })
  assert.equal(hostile.page, saved.page)
  assert.ok(!hostile.schemes.some((s) => s.id.includes('"')))
  assert.ok(hostile.schemes.length <= MAX_SCHEMES)
  assert.deepEqual(withDraftSchemes(saved, 'junk'), saved)
}
console.log('color-logic.test.ts: draft schemes passed')

// ── a deleted scheme reloads the preview, and its sections fall back ──
{
  const saved = { ...sys(), schemes: [...sys().schemes, { id: 'scheme-1', name: 'Banner', jobs: sys().schemes[0].jobs }] }
  const draft = { ...saved, schemes: saved.schemes.filter((s) => s.id !== 'scheme-1') }
  const p = draftSchemesParam(saved, draft)
  assert.deepEqual(p, { page: 'light', ids: [], removed: ['scheme-1'] })
  const previewed = withDraftSchemes(saved, p)
  assert.ok(!previewed.schemes.some((s) => s.id === 'scheme-1'), 'the deleted scheme is gone from the render')
  const keep = withDraftSchemes(saved, { removed: ['light', 'dark'] })
  assert.ok(keep.schemes.some((s) => s.id === 'light') && keep.schemes.some((s) => s.id === 'dark'), 'built-in schemes are never removed')
}
console.log('color-logic.test.ts: removed schemes passed')
