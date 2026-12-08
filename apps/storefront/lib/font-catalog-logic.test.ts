import assert from 'node:assert/strict'
import { FONT_CATALOG, FONT_CATEGORIES, inCatalog, searchFonts, typedFontName } from './font-catalog-logic'

// ── the catalogue ──
{
  const all = FONT_CATEGORIES.flatMap((c) => FONT_CATALOG[c.id])
  assert.equal(new Set(all).size, all.length, 'no family is listed twice')
  for (const f of all) assert.match(f, /^[A-Za-z0-9 ]{1,60}$/, `${f} is a plain family name`)
  // Every preset's fonts are offered, so picking a preset never leaves a name the list lacks.
  for (const f of ['Playfair Display', 'Inter', 'Archivo Black', 'Archivo', 'Fraunces', 'Nunito', 'Cormorant Garamond',
    'Space Grotesk', 'IBM Plex Sans', 'Lora', 'Source Sans 3']) assert.ok(inCatalog(f), f)
}

// ── search ──
{
  assert.equal(searchFonts('').length, FONT_CATEGORIES.length, 'no query lists every group')
  const pd = searchFonts('play disp').flatMap((g) => g.fonts)
  assert.deepEqual(pd, ['Playfair Display'], 'word prefixes match')
  assert.ok(searchFonts('GARAMOND').flatMap((g) => g.fonts).includes('EB Garamond'), 'case is ignored')
  assert.ok(searchFonts('aramon').flatMap((g) => g.fonts).includes('EB Garamond'), 'a substring matches')
  const mono = searchFonts('mono')
  assert.ok(mono.every((g) => g.fonts.length > 0), 'empty groups are dropped')
  assert.deepEqual(searchFonts('zzzz'), [])
}

// ── typed names ──
assert.equal(typedFontName('  Roboto   Slab '), 'Roboto Slab')
assert.equal(typedFontName('Bad;Font'), null)
assert.equal(typedFontName(''), null)
assert.equal(typedFontName('x'.repeat(61)), null)
assert.ok(inCatalog('inter') && !inCatalog('Comic Sans'))

console.log('font-catalog-logic.test.ts passed')
