import assert from 'node:assert/strict'
import { THEME_PRESETS, activePreset } from './theme-presets'
import { THEME_SCHEMA, isValidThemeValue } from './theme-schema'
import { parseColorSystem, resolveScheme, toneOf } from './color-logic'
import { colorSystemFromLegacy } from './color-legacy-logic'

// A preset is a COMPLETE theme: applying one must leave no field at a stale value
// from the previous look, so every preset sets every non-colour schema field, and its
// colours are a whole colour system (the old *_color columns are frozen).
const fieldIds = THEME_SCHEMA.filter((f) => !f.id.endsWith('_color')).map((f) => f.id).sort()
assert.ok(THEME_PRESETS.length >= 6, 'enough presets to be a real choice')
for (const p of THEME_PRESETS) {
  assert.deepEqual(Object.keys(p.values).sort(), fieldIds, `${p.id} sets every theme field and only those`)
  for (const [id, value] of Object.entries(p.values)) {
    assert.ok(isValidThemeValue(id, value), `${p.id}.${id} = ${value} passes the CSS whitelist`)
  }
  assert.ok(p.name && p.description, `${p.id} has a name and description`)
  assert.deepEqual(parseColorSystem(p.colors), p.colors, `${p.id} colours are a valid, saveable colour system`)
  // The swatch shows real preset colours, never a made-up palette.
  assert.ok(Object.values(p.colors.palette).includes(p.swatch.accent), `${p.id} swatch accent is in its palette`)
}
const ids = THEME_PRESETS.map((p) => p.id)
assert.equal(new Set(ids).size, ids.length, 'preset ids are unique')

// Classic IS the current defaults: an untouched store is on the Classic preset.
const classic = THEME_PRESETS.find((p) => p.id === 'classic')
assert.ok(classic, 'a classic preset exists')
for (const id of fieldIds) {
  const f = THEME_SCHEMA.find((x) => x.id === id)!
  const dflt = 'default' in f ? f.default : undefined
  assert.equal(classic.values[id], String(dflt), `classic.${id} equals the schema default`)
}
assert.deepEqual(classic.colors, colorSystemFromLegacy(null, undefined), 'classic colours are the old defaults converted')

// The active preset is DERIVED from the document, never stored: fonts and colours both match.
assert.equal(activePreset({})?.id, 'classic', 'an empty theme row (all defaults, no colours) is Classic')
assert.equal(activePreset(classic.values, classic.colors)?.id, 'classic')
assert.equal(activePreset({ ...classic.values, colors: JSON.parse(JSON.stringify(classic.colors)) })?.id, 'classic',
  'stored colours (a jsonb copy) are read from the row')
const noir = THEME_PRESETS.find((p) => p.id === 'noir')!
assert.equal(activePreset(noir.values, noir.colors)?.id, 'noir')
assert.equal(activePreset({ ...noir.values, heading_font: 'Inter' }, noir.colors), null, 'one changed font means no preset is active')
const tweaked = { ...noir.colors, palette: { ...noir.colors.palette, accent: '#123456' } }
assert.equal(activePreset(noir.values, tweaked), null, 'one changed colour means no preset is active')
// jsonb stores object keys in its own order: equality must not depend on it.
const reordered = { page: noir.colors.page, footer: noir.colors.footer, header: noir.colors.header,
  schemes: noir.colors.schemes.map((s) => ({ jobs: s.jobs, name: s.name, id: s.id })), palette: noir.colors.palette, version: 1 as const }
assert.equal(activePreset(noir.values, reordered)?.id, 'noir', 'key order does not matter')
// A number column comes back from the DB as a string ("1"), a form may hold 1.
assert.equal(activePreset({ ...classic.values, font_scale: 1 }, classic.colors)?.id, 'classic', 'numeric values compare as strings')

// Noir is dark by default: the page, header and footer wear its darkest scheme.
{
  const page = resolveScheme(noir.colors, noir.colors.page).colors.background
  assert.equal(toneOf(page), 'dark', 'noir page is dark')
  assert.equal(noir.colors.header, noir.colors.page)
  assert.equal(noir.colors.footer, noir.colors.page)
}

console.log('theme-presets.test.ts OK')
