import assert from 'node:assert/strict'
import { parseColorSystem, resolveScheme } from './color-logic'
import { HERO_DEFAULT_SCHEME, colorSystemFromLegacy, effectiveColorSystem } from './color-legacy-logic'

// ── legacy classic defaults ──
{
  const s = colorSystemFromLegacy(null, undefined)
  assert.equal(s.page, 'light')
  assert.equal(s.header, undefined)
  assert.equal(s.footer, undefined)
  assert.deepEqual(resolveScheme(s, 'light').colors, {
    background: '#ffffff', text: '#1c2228', headings: '#1c2228', button: '#1c2228', buttonText: '#ffffff', accent: '#c9a96e',
  })
  assert.equal(resolveScheme(s, 'dark').colors.background, '#1c2228', 'the dark scheme is the old primary band')
  assert.equal(HERO_DEFAULT_SCHEME, 'dark')
}

// ── a custom light store keeps its exact colours ──
{
  const row = { primary_color: '#C64600', background_color: '#FFFFFF', foreground_color: '#222222', accent_color: '#ffaa00', muted_color: '#eeeeee' }
  const light = resolveScheme(colorSystemFromLegacy(row, null), 'light').colors
  assert.equal(light.button, '#c64600')
  assert.equal(light.background, '#ffffff')
  assert.equal(light.text, '#222222')
  assert.equal(light.accent, '#ffaa00')
}

// ── legacy auto equals light ──
assert.deepEqual(colorSystemFromLegacy({ primary_color: '#0f766e' }, 'auto'), colorSystemFromLegacy({ primary_color: '#0f766e' }, undefined))

// ── legacy forced dark ──
{
  const weirdCandy = {
    primary_color: '#111111', background_color: '#ffffff', foreground_color: '#111111',
    dark_background_color: '#0a0a0a', dark_foreground_color: '#f5f5f5', dark_primary_color: '#ffffff',
    dark_accent_color: '#ff6a33', dark_muted_color: '#1a1a1a',
  }
  const s = colorSystemFromLegacy(weirdCandy, 'dark')
  assert.equal(s.page, 'ink')
  assert.equal(s.header, 'ink')
  assert.equal(s.footer, 'ink')
  assert.deepEqual(resolveScheme(s, 'ink').colors, {
    background: '#0a0a0a', text: '#f5f5f5', headings: '#f5f5f5', button: '#ffffff', buttonText: '#0a0a0a', accent: '#ff6a33',
  })
  // The hero band keeps the old dark-mode primary, but its text is the page's ink, not
  // near-white on near-white (the unreadable hero Weird Candy had before schemes).
  const hero = resolveScheme(s, HERO_DEFAULT_SCHEME).colors
  assert.equal(hero.background, '#ffffff')
  assert.equal(hero.text, '#0a0a0a')
  assert.equal(hero.headings, '#0a0a0a')
  assert.equal(hero.button, '#0a0a0a')
  assert.equal(hero.buttonText, '#ffffff')
}

// ── forced dark with no dark columns uses the old dark defaults ──
assert.equal(resolveScheme(colorSystemFromLegacy({}, 'dark'), 'ink').colors.background, '#0f0f10')

// ── effective prefers stored ──
{
  const stored = colorSystemFromLegacy({ primary_color: '#123456' }, undefined)
  assert.deepEqual(effectiveColorSystem({ colors: stored, primary_color: '#999999' }, undefined), stored)
  assert.deepEqual(effectiveColorSystem({ colors: { version: 9 }, primary_color: '#123456' }, undefined), stored, 'invalid stored colours fall back to legacy')
}

// ── legacy output is valid ──
for (const [row, mode] of [[null, undefined], [{ primary_color: '#ABC' }, 'light'], [{}, 'dark'], [{ dark_primary_color: 'not a colour' }, 'dark']] as const) {
  assert.ok(parseColorSystem(colorSystemFromLegacy(row as Record<string, unknown> | null, mode)), `valid for ${JSON.stringify(row)} ${mode}`)
}

console.log('color-legacy-logic.test.ts OK')
