import assert from 'node:assert/strict'
import { addScheme, deleteScheme, renameScheme, setJob, setPalette, setPart } from './colors-ops'
import { MAX_SCHEMES, parseColorSystem, resolveScheme, type ColorSystem } from '@/lib/color-logic'
import { colorSystemFromLegacy } from '@/lib/color-legacy-logic'

const base = (): ColorSystem => colorSystemFromLegacy(null, undefined)

// ── setPalette: every job linked to the colour follows it; custom colours do not ──
{
  const withCustom = setJob(base(), 'light', 'accent', { hex: '#00ff00' })
  const next = setPalette(withCustom, 'accent', '#FF0000')
  assert.equal(next.palette.accent, '#ff0000', 'stored normalised')
  assert.equal(resolveScheme(next, 'dark').colors.accent, '#ff0000', 'a linked job follows the palette')
  assert.equal(resolveScheme(next, 'light').colors.accent, '#00ff00', 'a custom colour stays')
  assert.equal(setPalette(withCustom, 'accent', 'red;}'), withCustom, 'an invalid colour changes nothing')
  assert.ok(parseColorSystem(next), 'still valid')
}

// ── setJob ──
{
  const next = setJob(base(), 'soft', 'button', { palette: 'accent' })
  assert.deepEqual(next.schemes.find((s) => s.id === 'soft')!.jobs.button, { palette: 'accent' })
  const s = base()
  assert.equal(setJob(s, 'nope', 'button', { palette: 'accent' }), s, 'unknown scheme: unchanged')
  assert.equal(setJob(s, 'soft', 'button', { hex: 'zzz' }), s, 'invalid colour: unchanged')
}

// ── addScheme copies a scheme, with a fresh id, and stops at the limit ──
{
  let s = base()
  s = addScheme(s, 'dark')
  const added = s.schemes[s.schemes.length - 1]
  assert.ok(!['light', 'soft', 'accent', 'dark', 'ink'].includes(added.id), 'a new id')
  assert.deepEqual(added.jobs, s.schemes.find((x) => x.id === 'dark')!.jobs, 'copied from the source')
  assert.ok(parseColorSystem(s), 'still valid')
  while (s.schemes.length < MAX_SCHEMES) s = addScheme(s, 'light')
  const ids = s.schemes.map((x) => x.id)
  assert.equal(new Set(ids).size, ids.length, 'ids stay unique')
  assert.equal(addScheme(s, 'light'), s, `refuses past ${MAX_SCHEMES}`)
}

// ── renameScheme ──
{
  const s = addScheme(base(), 'light')
  const id = s.schemes[s.schemes.length - 1].id
  assert.equal(renameScheme(s, id, '  Banner  ').schemes.find((x) => x.id === id)!.name, 'Banner')
  assert.equal(renameScheme(s, id, '   '), s, 'blank name refused')
  assert.equal(renameScheme(s, id, 'x'.repeat(41)), s, 'over 40 refused')
}

// ── deleteScheme: generated ones stay; references fall back ──
{
  const s = base()
  assert.equal(deleteScheme(s, 'light'), s, 'a generated scheme cannot be deleted')
  let c = addScheme(s, 'ink')
  const id = c.schemes[c.schemes.length - 1].id
  c = setPart(setPart(setPart(c, 'header', id), 'footer', id), 'page', id)
  const after = deleteScheme(c, id)
  assert.ok(!after.schemes.some((x) => x.id === id), 'gone')
  assert.equal(after.header, undefined, 'header falls back to the layout default')
  assert.equal(after.footer, undefined)
  assert.equal(after.page, 'light', 'the page falls back to light')
  assert.ok(parseColorSystem(after), 'still valid')
}

// ── setPart: page/header/footer point only at schemes that exist ──
{
  const s = base()
  assert.equal(setPart(s, 'header', 'ink').header, 'ink')
  assert.equal(setPart(setPart(s, 'header', 'ink'), 'header', null).header, undefined, 'null clears to the layout default')
  assert.equal(setPart(s, 'page', null), s, 'the page always has a scheme')
  assert.equal(setPart(s, 'footer', 'nope'), s, 'unknown id refused')
}

console.log('colors-ops.test.ts OK')
