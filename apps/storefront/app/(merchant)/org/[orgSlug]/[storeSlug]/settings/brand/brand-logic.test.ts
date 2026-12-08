import { test } from 'node:test'
import assert from 'node:assert/strict'
import { brandPatch, draftFromStore, isBrandDirty, themeSummary } from './brand-logic.ts'

const d = draftFromStore({ logo_url: 'https://x/logo.png', icon_url: null }, { logoPath: 'a/logo/logo.png' })

test('dirty only when a field differs', () => {
    assert.equal(isBrandDirty(d, { ...d }), false)
    assert.equal(isBrandDirty(d, { ...d, iconUrl: 'https://x/i.png' }), true)
})

test('patch maps empty values to null and keeps paths in the settings merge', () => {
    const p = brandPatch(d)
    assert.deepEqual(p.columns, { logo_url: 'https://x/logo.png', icon_url: null })
    assert.deepEqual(p.settings, {
        logoPath: 'a/logo/logo.png', logoDarkUrl: null, logoDarkPath: null, logoSize: 'md', iconPath: null,
    })
})

test('patch never touches hero, gallery or the old colour mode', () => {
    // colorMode is frozen: the colour conversion still reads it, so the Look page must not rewrite it.
    for (const k of Object.keys(brandPatch(d).settings)) assert.ok(!/hero|gallery|slides|colorMode/i.test(k), k)
})

test('theme summary shows the palette, converted when nothing is saved', () => {
    const s = themeSummary({ primary_color: 'red; background:url(x)', accent_color: '#abc', heading_font: ' Lora ' })
    assert.deepEqual(s.swatches.map((x) => x.label), ['Light', 'Soft', 'Accent', 'Dark', 'Ink'])
    assert.equal(s.swatches[3].color, '#1c2228', 'a bad old value falls back')
    assert.equal(s.swatches[2].color, '#aabbcc')
    assert.equal(s.headingFont, 'Lora')
    assert.equal(s.bodyFont, 'Inter')
    assert.equal(themeSummary({}, 'dark').swatches[4].color, '#0f0f10', 'forced dark converts its dark colours')
    for (const x of themeSummary(null).swatches) assert.match(x.color, /^#[0-9a-f]{6}$/)
})

test('draft reads size safely and flags changes to it', () => {
    const x = draftFromStore({ logo_url: null, icon_url: null }, { logoSize: 'huge', logoDarkUrl: 'https://x/d.png' })
    assert.equal(x.logoSize, 'md')
    assert.equal(x.logoDarkUrl, 'https://x/d.png')
    assert.equal(isBrandDirty(x, { ...x, logoSize: 'lg' }), true)
})
