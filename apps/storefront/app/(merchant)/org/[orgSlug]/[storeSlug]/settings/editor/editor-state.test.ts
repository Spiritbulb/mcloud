import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
    editorReducer, initEditor, isDocDirty, listFor, openSectionIndex, pagesChanges, remapIndex, sectionsOf, settingsPatch, themePatch,
    type EditorDoc,
} from './editor-state'
import type { EditorPage } from './page-ops'
import type { Section } from './section-ops'

const HOME = 'home-id'
const ABOUT = 'about-id'
const homePage = (sections: Section[]): EditorPage => ({ id: HOME, slug: '', title: 'Home', isPublished: true, showInNav: true, sections })
const aboutPage: EditorPage = { id: ABOUT, slug: 'about', title: 'About', isPublished: true, showInNav: true, sections: [{ type: 'story' }] }

const doc = ({ sections, ...over }: Partial<EditorDoc> & { sections?: Section[] } = {}): EditorDoc => ({
    theme: { primary_color: '#111111' },
    pages: [homePage(sections ?? [{ type: 'hero' }, { type: 'featured', settings: { heading: 'Top' } }])],
    settings: { mission: 'Wells', other: 'kept' },
    ...over,
})
const home = (d: EditorDoc) => sectionsOf(d, HOME)

test('a fresh editor is clean and has nothing to undo', () => {
    const s = initEditor(doc())
    assert.equal(isDocDirty(s), false)
    assert.equal(editorReducer(s, { type: 'undo' }), s)
})

test('typing in one field is one undo step; a different field is another', () => {
    let s = initEditor(doc())
    s = editorReducer(s, { type: 'section-field', page: HOME, index: 1, field: 'heading', value: 'T' })
    s = editorReducer(s, { type: 'section-field', page: HOME, index: 1, field: 'heading', value: 'To' })
    s = editorReducer(s, { type: 'section-field', page: HOME, index: 1, field: 'heading', value: 'Tops' })
    s = editorReducer(s, { type: 'theme', id: 'primary_color', value: '#222222' })
    assert.equal(s.past.length, 2)
    s = editorReducer(s, { type: 'undo' })
    assert.equal(s.present.theme.primary_color, '#111111')
    assert.equal(home(s.present)[1].settings?.heading, 'Tops')
    s = editorReducer(s, { type: 'undo' })
    assert.equal(home(s.present)[1].settings?.heading, 'Top')
    assert.equal(isDocDirty(s), false, 'undoing everything is clean again')
    s = editorReducer(s, { type: 'redo' })
    assert.equal(home(s.present)[1].settings?.heading, 'Tops')
})

test('a new edit clears the redo stack', () => {
    let s = initEditor(doc())
    s = editorReducer(s, { type: 'setting', key: 'mission', value: 'A' })
    s = editorReducer(s, { type: 'undo' })
    s = editorReducer(s, { type: 'setting', key: 'missionHeadline', value: 'B' })
    assert.equal(s.future.length, 0)
})

test('a no-op edit adds no history', () => {
    const s = initEditor(doc())
    assert.equal(editorReducer(s, { type: 'setting', key: 'mission', value: 'Wells' }), s)
    assert.equal(editorReducer(s, { type: 'section-field', page: HOME, index: 9, field: 'x', value: 'y' }), s)
})

test('section add uses the supplied seed, and delete is undoable', () => {
    let s = initEditor(doc())
    s = editorReducer(s, { type: 'section-op', page: HOME, op: { op: 'add', index: 1, sectionType: 'gallery' }, section: { type: 'gallery', settings: { limit: 8 } } })
    assert.deepEqual(home(s.present).map((x) => x.type), ['hero', 'gallery', 'featured'])
    s = editorReducer(s, { type: 'section-op', page: HOME, op: { op: 'delete', index: 0 } })
    assert.deepEqual(home(s.present).map((x) => x.type), ['gallery', 'featured'])
    s = editorReducer(s, { type: 'undo' })
    assert.deepEqual(home(s.present).map((x) => x.type), ['hero', 'gallery', 'featured'])
})

test('two adds of the same seed are independent copies', () => {
    let s = initEditor(doc({ sections: [] }))
    const seed = { type: 'gallery', settings: { limit: 8 } }
    s = editorReducer(s, { type: 'section-op', page: HOME, op: { op: 'add', index: 0, sectionType: 'gallery' }, section: seed })
    s = editorReducer(s, { type: 'section-op', page: HOME, op: { op: 'add', index: 1, sectionType: 'gallery' }, section: seed })
    s = editorReducer(s, { type: 'section-field', page: HOME, index: 0, field: 'limit', value: 3 })
    assert.equal(home(s.present)[1].settings?.limit, 8)
    assert.equal(seed.settings.limit, 8)
})

test('a legacy hero is normalised into a slide on its first edit, keeping the mission copy', () => {
    const legacy = { missionHeadline: 'Clean water', mission: 'We dig wells', heroImage: 'https://x/y.jpg' }
    assert.equal(listFor('heroSlides', legacy).length, 1)
    let s = initEditor(doc({ settings: legacy }))
    s = editorReducer(s, { type: 'item-edit', list: 'heroSlides', index: 0, key: 'accent', value: 'New' })
    const slides = s.present.settings.heroSlides as Record<string, string>[]
    assert.equal(slides[0].title, 'Clean water')
    assert.equal(slides[0].subtitle, 'We dig wells')
    assert.equal(slides[0].image, 'https://x/y.jpg')
    assert.equal(slides[0].accent, 'New')
})

test('an item edit past the end is dropped, not grown into a hole', () => {
    const s = initEditor(doc({ settings: { programs: [{ title: 'A' }] } }))
    assert.equal(editorReducer(s, { type: 'item-edit', list: 'programs', index: 3, key: 'title', value: 'x' }), s)
})

test('settingsPatch sends only changed keys, as typed', () => {
    const saved = { mission: 'Wells', galleryPhotos: [], socials: { x: 1 } }
    const current = { ...saved, mission: '  Clean wells  ', galleryPhotos: [{ image: 'g.jpg', caption: ' Hi ' }] }
    const patch = settingsPatch(saved, current)
    assert.deepEqual(patch, { mission: '  Clean wells  ', galleryPhotos: [{ image: 'g.jpg', caption: ' Hi ' }] })
})

test('settingsPatch is empty when nothing changed', () => {
    const saved = { heroSlides: [{ title: 'A' }] }
    assert.deepEqual(settingsPatch(saved, saved), {})
    const patch = settingsPatch(saved, { heroSlides: [{ title: ' B ' }] })
    assert.deepEqual(patch, { heroSlides: [{ title: ' B ' }] })
})

test('a save marks only the parts that succeeded, and adopts normalised settings', () => {
    let s = initEditor(doc())
    s = editorReducer(s, { type: 'theme', id: 'primary_color', value: '#222222' })
    s = editorReducer(s, { type: 'setting', key: 'mission', value: ' Wells and pumps ' })
    const snapshot = s.present
    s = editorReducer(s, { type: 'saved', snapshot, theme: false, pages: true, settingsPatch: { mission: 'Wells and pumps' } })
    assert.equal(s.present.settings.mission, 'Wells and pumps')
    assert.equal(s.saved.settings.other, 'kept')
    assert.equal(isDocDirty(s), true, 'the failed theme write is still unsaved')
    assert.deepEqual(themePatch(s.saved.theme, s.present.theme, [{ id: 'primary_color' }]), { primary_color: '#222222' })
})

test('an edit made while saving is not overwritten by the normalised value', () => {
    let s = initEditor(doc())
    s = editorReducer(s, { type: 'setting', key: 'mission', value: ' A ' })
    const snapshot = s.present
    s = editorReducer(s, { type: 'setting', key: 'mission', value: ' AB ' })
    s = editorReducer(s, { type: 'saved', snapshot, theme: true, pages: true, settingsPatch: { mission: 'A' } })
    assert.equal(s.present.settings.mission, ' AB ')
    assert.equal(isDocDirty(s), true)
})

test('discard returns to the saved document and can itself be undone', () => {
    let s = initEditor(doc())
    s = editorReducer(s, { type: 'section-op', page: HOME, op: { op: 'delete', index: 0 } })
    s = editorReducer(s, { type: 'discard' })
    assert.equal(isDocDirty(s), false)
    s = editorReducer(s, { type: 'undo' })
    assert.equal(home(s.present).length, 1)
})

test('themePatch skips unchanged values, number or string', () => {
    const fields = [{ id: 'font_scale', default: 1 }, { id: 'heading_font', default: 'Playfair Display' }]
    assert.deepEqual(themePatch({ font_scale: 1 }, { font_scale: '1', heading_font: 'Lora' }, fields), { heading_font: 'Lora' })
})

test('themePatch sends the default for a cleared field, and nothing if it was already blank', () => {
    const fields = [{ id: 'body_font', default: 'Inter' }, { id: 'heading_font', default: 'Playfair Display' }]
    assert.deepEqual(themePatch({ body_font: 'Lora' }, { body_font: '' }, fields), { body_font: 'Inter' })
    assert.deepEqual(themePatch({}, { heading_font: '' }, fields), {})
    assert.deepEqual(themePatch({ body_font: 'Inter' }, { body_font: '' }, fields), {})
})

test('remapIndex follows the open section through moves, deletes and inserts', () => {
    assert.equal(remapIndex(2, { op: 'move', index: 2, to: 0 }), 0)
    assert.equal(remapIndex(1, { op: 'move', index: 0, to: 2 }), 0)
    assert.equal(remapIndex(1, { op: 'move', index: 3, to: 0 }), 2)
    assert.equal(remapIndex(1, { op: 'move', index: 3, to: 2 }), 1)
    assert.equal(remapIndex(1, { op: 'delete', index: 1 }), null)
    assert.equal(remapIndex(3, { op: 'delete', index: 1 }), 2)
    assert.equal(remapIndex(1, { op: 'duplicate', index: 0 }), 2)
    assert.equal(remapIndex(1, { op: 'duplicate', index: 1 }), 1)
    assert.equal(remapIndex(1, { op: 'add', index: 1, sectionType: 'gallery' }), 2)
    assert.equal(remapIndex(1, { op: 'add', index: 2, sectionType: 'gallery' }), 1)
})

test('applying a preset writes every value as ONE undo step', () => {
    let s = initEditor(doc())
    s = editorReducer(s, { type: 'theme-set', values: { primary_color: '#222222', accent_color: '#abcdef', heading_font: 'Lora' } })
    assert.equal(s.present.theme.primary_color, '#222222')
    assert.equal(s.present.theme.heading_font, 'Lora')
    assert.equal(s.past.length, 1)
    s = editorReducer(s, { type: 'undo' })
    assert.equal(s.present.theme.primary_color, '#111111')
    assert.equal(s.present.theme.accent_color, undefined)
})

test('applying a preset that changes nothing adds no history', () => {
    const s = initEditor(doc())
    assert.equal(editorReducer(s, { type: 'theme-set', values: { primary_color: '#111111' } }), s)
})

test('picking a layout is one undo step and is saved as a settings key', () => {
    let s = initEditor(doc({ settings: { themeId: 'classic', other: 'kept' } }))
    s = editorReducer(s, { type: 'setting', key: 'themeId', value: 'studio' })
    assert.deepEqual(settingsPatch(s.saved.settings, s.present.settings), { themeId: 'studio' })
    s = editorReducer(s, { type: 'setting', key: 'themeId', value: 'soft' })
    assert.equal(s.past.length, 1, 'switching again coalesces into the same step')
    s = editorReducer(s, { type: 'undo' })
    assert.equal(s.present.settings.themeId, 'classic')
    assert.equal(isDocDirty(s), false)
})

// ── Colours: the whole system is one value in theme.colors ──
import { colorSystemFromLegacy } from '@/lib/color-legacy-logic'
import { setPalette } from './colors-ops'
import { THEME_SCHEMA } from '@/lib/theme-schema'

test('a colours edit is dirty, undoable, and a run of edits to one control is one step', () => {
    const colors = colorSystemFromLegacy(null, undefined)
    let s = initEditor(doc({ theme: { heading_font: 'Inter', colors } }))
    const a = setPalette(colors, 'accent', '#ff0000')
    s = editorReducer(s, { type: 'colors', system: a, key: 'palette:accent' })
    assert.equal(isDocDirty(s), true)
    s = editorReducer(s, { type: 'colors', system: setPalette(a, 'accent', '#ee0000'), key: 'palette:accent' })
    assert.equal(s.past.length, 1, 'dragging one picker is one undo step')
    s = editorReducer(s, { type: 'colors', system: s.present.theme.colors as typeof colors, key: 'palette:accent' })
    assert.equal(s.past.length, 1, 'the same system changes nothing')
    s = editorReducer(s, { type: 'undo' })
    assert.deepEqual(s.present.theme.colors, colors, 'undo restores the previous system')
    assert.equal(isDocDirty(s), false)
})

test('themePatch never sends colours; a save marks colours saved only if their write worked', () => {
    const colors = colorSystemFromLegacy(null, undefined)
    let s = initEditor(doc({ theme: { heading_font: 'Inter', colors } }))
    const next = setPalette(colors, 'accent', '#ff0000')
    s = editorReducer(s, { type: 'colors', system: next, key: null })
    s = editorReducer(s, { type: 'theme', id: 'heading_font', value: 'Lora' })
    assert.ok(!('colors' in themePatch(s.saved.theme, s.present.theme, THEME_SCHEMA)), 'colours are not a column patch')
    const snapshot = s.present
    const failed = editorReducer(s, { type: 'saved', snapshot, theme: true, colors: false, pages: true, settingsPatch: null })
    assert.equal(failed.saved.theme.heading_font, 'Lora', 'the fonts saved')
    assert.deepEqual(failed.saved.theme.colors, colors, 'the colours did not')
    assert.equal(isDocDirty(failed), true)
    const ok = editorReducer(s, { type: 'saved', snapshot, theme: true, colors: true, pages: true, settingsPatch: null })
    assert.equal(isDocDirty(ok), false)
})

test('picking the preset that is already on adds no undo step', () => {
    const colors = colorSystemFromLegacy(null, undefined)
    let s = initEditor(doc({ theme: { heading_font: 'Inter', colors } }))
    // Equal but not the same object, as after a reload (the saved copy came through jsonb).
    s = editorReducer(s, { type: 'theme-set', values: { heading_font: 'Inter', colors: structuredClone(colors) } })
    assert.equal(s.past.length, 0)
    assert.equal(isDocDirty(s), false)
})

test('a section list edit coalesces by its own key, and a structural one never does', () => {
    let s = initEditor(doc({ sections: [{ type: 'faq', settings: { items: [{ title: 'Q' }] } }] }))
    s = editorReducer(s, { type: 'section-field', page: HOME, index: 0, field: 'items', value: [{ title: 'Qa' }], key: 'items:0:title' })
    s = editorReducer(s, { type: 'section-field', page: HOME, index: 0, field: 'items', value: [{ title: 'Qab' }], key: 'items:0:title' })
    assert.equal(s.past.length, 1, 'typing in one item field is one step')
    s = editorReducer(s, { type: 'section-field', page: HOME, index: 0, field: 'items', value: [{ title: 'Qab' }, {}], key: null })
    s = editorReducer(s, { type: 'section-field', page: HOME, index: 0, field: 'items', value: [{ title: 'Qab' }, {}, {}], key: null })
    assert.equal(s.past.length, 3, 'each add is its own step')
    s = editorReducer(s, { type: 'undo' })
    assert.equal((home(s.present)[0].settings!.items as unknown[]).length, 2)
})

test('a section edit on one page leaves the others alone', () => {
    let s = initEditor(doc({ pages: [homePage([{ type: 'hero' }]), aboutPage] }))
    s = editorReducer(s, { type: 'section-field', page: ABOUT, index: 0, field: 'heading', value: 'Us' })
    assert.equal(sectionsOf(s.present, ABOUT)[0].settings?.heading, 'Us')
    assert.deepEqual(home(s.present), [{ type: 'hero' }])
})

test('typing the same field on two pages is two undo steps', () => {
    let s = initEditor(doc({ pages: [homePage([{ type: 'story' }]), aboutPage] }))
    s = editorReducer(s, { type: 'section-field', page: HOME, index: 0, field: 'heading', value: 'A' })
    s = editorReducer(s, { type: 'section-field', page: ABOUT, index: 0, field: 'heading', value: 'B' })
    assert.equal(s.past.length, 2)
})

test('a page op is undoable, and deleting a page then undoing restores it', () => {
    let s = initEditor(doc({ pages: [homePage([{ type: 'hero' }]), aboutPage] }))
    s = editorReducer(s, { type: 'page-op', op: { op: 'delete', id: ABOUT } })
    assert.equal(s.present.pages.length, 1)
    s = editorReducer(s, { type: 'undo' })
    assert.deepEqual(s.present.pages[1], aboutPage)
    assert.equal(isDocDirty(s), false)
})

test('sectionsOf an unknown page is empty', () => {
    assert.deepEqual(sectionsOf(doc(), 'nope'), [])
})

test('pagesChanges: nothing changed sends nothing', () => {
    const pages = [homePage([{ type: 'hero' }]), aboutPage]
    assert.deepEqual(pagesChanges(pages, pages), { upserts: [], deletes: [] })
})

test('pagesChanges: a content edit sends only that page, at its index', () => {
    const saved = [homePage([{ type: 'hero' }]), aboutPage]
    const present = [saved[0], { ...aboutPage, title: 'About us' }]
    const c = pagesChanges(saved, present)
    assert.deepEqual(c.deletes, [])
    assert.deepEqual(c.upserts.map((p) => [p.id, p.title, p.position]), [[ABOUT, 'About us', 1]])
})

test('pagesChanges: an add, delete or move sends every page with its index as position', () => {
    const contact: EditorPage = { ...aboutPage, id: 'contact-id', slug: 'contact', title: 'Contact' }
    const saved = [homePage([{ type: 'hero' }]), aboutPage, contact]
    const moved = [saved[0], contact, aboutPage]
    assert.deepEqual(pagesChanges(saved, moved).upserts.map((p) => [p.id, p.position]), [[HOME, 0], ['contact-id', 1], [ABOUT, 2]])
    const removed = [saved[0], contact]
    const c = pagesChanges(saved, removed)
    assert.deepEqual(c.deletes, [ABOUT])
    assert.deepEqual(c.upserts.map((p) => [p.id, p.position]), [[HOME, 0], ['contact-id', 1]])
})

test('a save with pages: true marks the pages saved', () => {
    let s = initEditor(doc({ pages: [homePage([{ type: 'hero' }]), aboutPage] }))
    s = editorReducer(s, { type: 'page-op', op: { op: 'rename', id: ABOUT, title: 'Us' } })
    s = editorReducer(s, { type: 'saved', snapshot: s.present, theme: true, pages: true, settingsPatch: null })
    assert.equal(isDocDirty(s), false)
})

test('a save with pages: false keeps the pages dirty', () => {
    let s = initEditor(doc({ pages: [homePage([{ type: 'hero' }]), aboutPage] }))
    s = editorReducer(s, { type: 'page-op', op: { op: 'rename', id: ABOUT, title: 'Us' } })
    s = editorReducer(s, { type: 'saved', snapshot: s.present, theme: true, pages: false, settingsPatch: null })
    assert.equal(isDocDirty(s), true)
})

test('openSectionIndex closes the panel when the open page fell back, or the index is stale', () => {
    assert.equal(openSectionIndex(1, 3, 'a', 'a'), 1)
    assert.equal(openSectionIndex(1, 3, 'home', 'a'), null, 'the open page is gone: never edit Home by its index')
    assert.equal(openSectionIndex(3, 3, 'a', 'a'), null)
    assert.equal(openSectionIndex(null, 3, 'a', 'a'), null)
})
