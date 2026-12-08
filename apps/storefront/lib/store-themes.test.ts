import assert from 'node:assert/strict'
import {
  STORE_THEMES, UPGRADE_TARGET, isStoreThemeId, presetForAdoption, resolveThemeId, templateKeyFor,
} from './store-themes'
import { THEME_PRESETS } from './theme-presets'

const presetOf = (id: string) => THEME_PRESETS.find((p) => p.id === id)!
const preset = (id: string) => presetOf(id).values
const adopted = (id: string) => ({ values: { ...presetOf(id).values }, colors: presetOf(id).colors })

// A missing or unknown theme is Classic, so every existing store renders unchanged.
assert.equal(resolveThemeId(undefined), 'classic')
assert.equal(resolveThemeId(null), 'classic')
assert.equal(resolveThemeId({}), 'classic')
assert.equal(resolveThemeId({ themeId: 'bogus' }), 'classic')
assert.equal(resolveThemeId({ themeId: 5 }), 'classic')
assert.equal(resolveThemeId({ themeId: 'soft' }), 'soft')
assert.equal(resolveThemeId('soft'), 'classic', 'a bare string is not a settings object')
assert.ok(isStoreThemeId('studio') && !isStoreThemeId('Studio') && !isStoreThemeId(undefined))

// A theme without a template falls back to Classic's, section by section.
assert.equal(templateKeyFor('studio', 'hero', () => true), 'studio/sections/hero')
assert.equal(templateKeyFor('studio', 'hero', () => false), 'classic/sections/hero')
assert.equal(templateKeyFor('classic', 'hero', () => false), 'classic/sections/hero')

// Update keeps a merchant's own colours; only an untouched Classic look moves to the theme's default.
assert.deepEqual(presetForAdoption({}, 'studio'), adopted('bold'), 'empty theme row takes the default')
assert.deepEqual(presetForAdoption(preset('classic'), 'studio'), adopted('bold'))
assert.deepEqual(presetForAdoption({ ...preset('classic'), colors: presetOf('classic').colors }, 'studio'), adopted('bold'),
  'saved colours equal to Classic are still untouched Classic')
assert.deepEqual(presetForAdoption({}, 'soft'), adopted('market'), 'soft default')
assert.equal(presetForAdoption({ primary_color: '#123456' }, 'studio'), null, 'customised old colours kept')
assert.equal(presetForAdoption({ colors: presetOf('noir').colors }, 'studio'), null, 'saved colours kept')
assert.equal(presetForAdoption({ ...preset('noir'), colors: presetOf('noir').colors }, 'studio'), null, 'another preset is kept')
assert.equal(presetForAdoption({}, 'studio', 'dark'), null, 'a forced-dark store has its own look')

// The registry itself.
const ids = STORE_THEMES.map((t) => t.id)
assert.deepEqual(ids, ['classic-2', 'studio', 'soft', 'classic'])
assert.equal(new Set(ids).size, ids.length)
const presetIds = new Set(THEME_PRESETS.map((p) => p.id))
for (const t of STORE_THEMES) {
  assert.ok(t.name && t.description, `${t.id} has copy`)
  assert.ok(presetIds.has(t.defaultPreset), `${t.id} default is a real preset`)
  for (const s of t.suggestedPresets) assert.ok(presetIds.has(s), `${t.id} suggests a real preset: ${s}`)
}
assert.equal(STORE_THEMES.find((t) => t.id === 'classic')?.released, true)
assert.equal(STORE_THEMES.find((t) => t.id === 'classic')?.name, 'Classic (original)')
assert.equal(UPGRADE_TARGET, 'classic-2')

console.log('store-themes.test.ts OK')

// ── Update (adoptTheme) write plan ─────────────────────────────────────────────
import { adoptionWrites } from './store-themes'
{
  const fresh = adoptionWrites({}, 'studio')
  assert.deepEqual(fresh.settingsPatch, { themeId: 'studio' }, 'only themeId is written to settings')
  assert.deepEqual(fresh.themeValues, preset('bold'), 'an untouched store takes the theme default')
  assert.deepEqual(fresh.colors, presetOf('bold').colors, 'and its colours')
  const custom = adoptionWrites({ ...preset('classic'), accent_color: '#ff0000' }, 'studio')
  assert.deepEqual(custom.settingsPatch, { themeId: 'studio' })
  assert.equal(custom.themeValues, null, 'custom colours are never overwritten')
  assert.equal(custom.colors, null)
  const toClassic2 = adoptionWrites({}, 'classic-2')
  assert.deepEqual(toClassic2.themeValues, preset('classic'), 'Classic 2 keeps the Classic look')
  assert.deepEqual(toClassic2.colors, presetOf('classic').colors)
}
console.log('store-themes.test.ts: adoption assertions passed')

// ── Released means complete ─────────────────────────────────────────────────────
// A theme is offered to merchants only when it ships every Classic file, so a released
// theme never silently falls back to Classic for a section.
import { hasTemplate } from '@mcloud/liquid'
const FILES = ['hero', 'collections-grid', 'featured-products', 'all-products', 'services', 'gallery',
  'product-card']
for (const t of STORE_THEMES.filter((x) => x.released)) {
  for (const f of FILES) assert.ok(hasTemplate(`${t.id}/sections/${f}`), `${t.id} ships ${f}`)
}
assert.equal(STORE_THEMES.find((t) => t.id === UPGRADE_TARGET)?.released, true, 'the Update target is released')
console.log('store-themes.test.ts: release completeness passed')

// ── adoptTheme must not mistake a failed read for "untouched Classic" ──────────
import { themeRowForAdoption } from './store-themes'
{
  assert.equal(themeRowForAdoption({ data: null, error: { message: 'timeout' } }), null, 'a read error stops the update')
  assert.deepEqual(themeRowForAdoption({ data: null, error: null }), {}, 'no row at all is the default look')
  assert.deepEqual(themeRowForAdoption({ data: { primary_color: '#123456' }, error: null }), { primary_color: '#123456' })
}
console.log('store-themes.test.ts: read-error assertions passed')

// ── Header and footer schemes: the layout's default unless the store chose ────────
import { headerFooterSchemes } from './store-themes'
import { colorSystemFromLegacy } from './color-legacy-logic'
{
  const sys = colorSystemFromLegacy(null, undefined)
  assert.deepEqual(headerFooterSchemes(sys, 'studio'), { header: 'light', footer: 'ink' }, 'studio inverts its footer')
  assert.deepEqual(headerFooterSchemes(sys, 'classic'), { header: 'light', footer: 'light' })
  assert.deepEqual(headerFooterSchemes({ ...sys, header: 'dark', footer: 'soft' }, 'studio'), { header: 'dark', footer: 'soft' }, 'a stored choice wins')
  assert.deepEqual(headerFooterSchemes({ ...sys, header: 'gone' }, 'classic'), { header: 'light', footer: 'light' }, 'an unknown id is Light')
}
console.log('store-themes.test.ts: header/footer scheme assertions passed')
