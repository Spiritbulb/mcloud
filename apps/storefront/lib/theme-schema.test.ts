import assert from 'node:assert/strict'
import { THEME_SCHEMA, THEME_COLUMNS, isValidThemeValue } from './theme-schema'

// Every field maps to a real store_themes column. This is what stops the schema
// and the table drifting apart.
const REAL_COLUMNS = new Set([
  'theme_id',
  'primary_color', 'secondary_color', 'accent_color',
  'background_color', 'foreground_color', 'muted_color',
  'dark_primary_color', 'dark_background_color', 'dark_foreground_color', 'dark_muted_color',
  'dark_accent_color', 'dark_secondary_color',
  'heading_font', 'body_font', 'border_radius', 'font_scale',
])
for (const f of THEME_SCHEMA) {
  assert.ok(REAL_COLUMNS.has(f.id), `${f.id} is a real store_themes column`)
}
const ids = THEME_SCHEMA.map((f) => f.id)
assert.equal(new Set(ids).size, ids.length, 'field ids are unique')
assert.deepEqual([...THEME_COLUMNS].sort(), ids.sort(), 'THEME_COLUMNS matches the schema')

// Colours are not theme fields any more: they are the colour system (store_themes.colors),
// and the old columns are frozen, so neither the Editor nor updateStoreTheme can write them.
import { LEGACY_COLOR_COLUMNS } from './theme-schema'
for (const id of LEGACY_COLOR_COLUMNS) {
  assert.ok(REAL_COLUMNS.has(id), `${id} is a real (frozen) column`)
  assert.ok(!ids.includes(id), `${id} is not editable`)
  assert.ok(!isValidThemeValue(id, '#ffffff'), `${id} cannot be written`)
}
assert.deepEqual(ids.sort(), ['body_font', 'border_radius', 'font_scale', 'heading_font'])

assert.ok(isValidThemeValue('heading_font', 'Quicksand'))
assert.ok(isValidThemeValue('heading_font', 'Playfair Display'))
assert.ok(!isValidThemeValue('heading_font', 'Evil"/><script>'), 'markup rejected')
assert.ok(!isValidThemeValue('heading_font', 'Foo;color:red'), 'punctuation rejected')

assert.ok(isValidThemeValue('border_radius', '8px'))
assert.ok(isValidThemeValue('border_radius', '0'))
assert.ok(!isValidThemeValue('border_radius', 'calc(100% - 2px)'), 'expressions rejected')

assert.ok(isValidThemeValue('font_scale', '1'))
assert.ok(isValidThemeValue('font_scale', '1.2'))
assert.ok(!isValidThemeValue('font_scale', '1;evil'), 'rejected')

assert.ok(!isValidThemeValue('not_a_field', 'x'), 'unknown field rejected outright')

console.log('theme-schema.test.ts OK')
