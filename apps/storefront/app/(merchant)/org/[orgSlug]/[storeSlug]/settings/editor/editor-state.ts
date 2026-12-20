// The Editor's document and history. Pure: no React, no registry, no network,
// so every rule here is unit-tested (editor-state.test.ts).
//
// One document holds everything the Editor changes:
//   theme    -> store_themes columns; theme.colors is the colour system (store_themes.colors)
//   pages    -> every pages row of the store (Home first); the open page is view state
//   settings -> stores.settings (hero slides, gallery photos ...)
//
// The sidebar and the image picker edit it through the same actions, and undo/redo
// covers all of them. The preview only displays it.

import { authoredSlides } from '@/lib/hero'
import { applySectionOp, type Section, type SectionOp } from './section-ops'
import { applyItemOp, type ItemOp } from './item-ops'
import { applyPageOp, type EditorPage, type PageOp } from './page-ops'
import type { PagesChanges, PageWrite } from '../pages-save-logic'
import { seedRecord } from './section-seeds'
import type { ColorSystem } from '@/lib/color-logic'

export type { Section }
export type Settings = Record<string, unknown>

export type EditorDoc = {
    theme: Record<string, unknown>
    /** Every page, in order. Home is first; a page's position is its index. */
    pages: EditorPage[]
    settings: Settings
}

export type EditorState = {
    /** What the database holds, as far as this tab knows. Dirty = present differs from it. */
    saved: EditorDoc
    present: EditorDoc
    past: EditorDoc[]
    future: EditorDoc[]
    /** Coalescing key of the last edit, so a run of keystrokes in one field is one undo step. */
    lastKey: string | null
    /** Bumped on every change, so a caller can tell whether anything happened since a moment. */
    version: number
}

export type EditorAction =
    | { type: 'theme'; id: string; value: unknown }
    /** Many theme values at once (a preset). One undo step. */
    | { type: 'theme-set'; values: Record<string, unknown> }
    /** The whole colour system after one edit. Edits with the same `key` (one picker being dragged) are one undo step. */
    | { type: 'colors'; system: ColorSystem; key: string | null }
    /**
     * `key` overrides how edits group into undo steps: an item list sends `items:<i>:<field>` while
     * typing and null for add/move/delete, which are always their own step. Absent: one step per field.
     */
    | { type: 'section-field'; page: string; index: number; field: string; value: unknown; key?: string | null }
    /** `section` is the seeded section for an `add`; the reducer stays registry-free. */
    | { type: 'section-op'; page: string; op: SectionOp; section?: Section }
    /** Add, remove, reorder, rename, publish ... a page. Always its own undo step. */
    | { type: 'page-op'; op: PageOp }
    | { type: 'setting'; key: string; value: unknown }
    | { type: 'item-edit'; list: string; index: number; key: string; value: unknown }
    | { type: 'item-op'; list: string; op: ItemOp }
    | { type: 'undo' }
    | { type: 'redo' }
    | { type: 'discard' }
    /** A save finished. Each part is marked saved only if its write succeeded. */
    | { type: 'saved'; snapshot: EditorDoc; theme: boolean; colors?: boolean; pages: boolean; settingsPatch: Settings | null }

const HISTORY_LIMIT = 100

export function initEditor(doc: EditorDoc): EditorState {
    return { saved: doc, present: doc, past: [], future: [], lastKey: null, version: 0 }
}

/**
 * The current value of a repeated list, ready to be edited.
 *
 * heroSlides is the special one: a legacy store has flat hero keys and NO heroSlides,
 * so an edit to heroSlides[0] would land in an empty array and vanish. It is
 * normalised into slides the first time it is touched, by authoredSlides(), the one
 * owner of that fallback chain (lib/hero.ts).
 */
export function listFor(list: string, settings: Settings): unknown[] {
    if (Array.isArray(settings[list])) return [...(settings[list] as unknown[])]
    if (list === 'heroSlides') return authoredSlides(settings)
    return []
}

export function editorReducer(state: EditorState, action: EditorAction): EditorState {
    switch (action.type) {
        case 'undo': {
            const prev = state.past[state.past.length - 1]
            if (!prev) return state
            return { ...state, present: prev, past: state.past.slice(0, -1), future: [state.present, ...state.future], lastKey: null, version: state.version + 1 }
        }
        case 'redo': {
            const next = state.future[0]
            if (!next) return state
            return { ...state, present: next, past: [...state.past, state.present], future: state.future.slice(1), lastKey: null, version: state.version + 1 }
        }
        case 'discard':
            if (!isDocDirty(state)) return state
            return commit(state, state.saved, null)
        case 'saved':
            return markSaved(state, action)
        default: {
            const next = applyEdit(state.present, action)
            if (next === state.present) return state
            return commit(state, next, keyOf(action))
        }
    }
}

/** Push `next` as the present. A run of edits with the same key replaces the last step instead of adding one. */
function commit(state: EditorState, next: EditorDoc, key: string | null): EditorState {
    if (key !== null && key === state.lastKey && state.past.length > 0) {
        return { ...state, present: next, future: [], version: state.version + 1 }
    }
    const past = [...state.past, state.present].slice(-HISTORY_LIMIT)
    return { ...state, present: next, past, future: [], lastKey: key, version: state.version + 1 }
}

function keyOf(action: EditorAction): string | null {
    switch (action.type) {
        case 'theme': return `theme:${action.id}`
        case 'colors': return action.key === null ? null : `colors:${action.key}`
        case 'section-field':
            if (action.key === null) return null
            return action.key === undefined
                ? `section:${action.page}:${action.index}:${action.field}`
                : `section:${action.page}:${action.index}:${action.field}:${action.key}`
        case 'setting': return `setting:${action.key}`
        case 'item-edit': return `item:${action.list}:${action.index}:${action.key}`
        // Structural changes are always their own step.
        default: return null
    }
}

function applyEdit(doc: EditorDoc, action: EditorAction): EditorDoc {
    switch (action.type) {
        case 'theme':
            if (doc.theme[action.id] === action.value) return doc
            return { ...doc, theme: { ...doc.theme, [action.id]: action.value } }

        case 'theme-set': {
            // By value: a preset's colours are an object, equal to the document's after a reload but never the same one.
            const changed = Object.entries(action.values).filter(([id, v]) => !sameValue(doc.theme[id], v))
            if (changed.length === 0) return doc
            return { ...doc, theme: { ...doc.theme, ...Object.fromEntries(changed) } }
        }

        case 'colors':
            if (sameValue(doc.theme.colors, action.system)) return doc
            return { ...doc, theme: { ...doc.theme, colors: action.system } }

        case 'section-field': {
            const current = sectionsOf(doc, action.page)
            const s = current[action.index]
            if (!s || s.settings?.[action.field] === action.value) return doc
            const sections = [...current]
            sections[action.index] = { ...s, settings: { ...s.settings, [action.field]: action.value } }
            return withSections(doc, action.page, sections)
        }

        case 'section-op': {
            if (action.op.op === 'add' && !action.section) return doc
            const section = action.section
            const current = sectionsOf(doc, action.page)
            if (!doc.pages.some((p) => p.id === action.page)) return doc
            const sections = applySectionOp(current, action.op, () => structuredClone(section!))
            return sections === current ? doc : withSections(doc, action.page, sections)
        }

        case 'page-op': {
            const pages = applyPageOp(doc.pages, action.op)
            return pages === doc.pages ? doc : { ...doc, pages }
        }

        case 'setting':
            if (doc.settings[action.key] === action.value) return doc
            return { ...doc, settings: { ...doc.settings, [action.key]: action.value } }

        case 'item-edit': {
            const arr = listFor(action.list, doc.settings)
            const item = arr[action.index]
            // An index past the end (a stale panel after an undo) is dropped rather
            // than growing a hole.
            if (!item || typeof item !== 'object') return doc
            if ((item as Record<string, unknown>)[action.key] === action.value) return doc
            arr[action.index] = { ...(item as Record<string, unknown>), [action.key]: action.value }
            return { ...doc, settings: { ...doc.settings, [action.list]: arr } }
        }

        case 'item-op': {
            const arr = listFor(action.list, doc.settings)
            const next = applyItemOp(arr, action.op, seedRecord)
            if (next === arr) return doc
            return { ...doc, settings: { ...doc.settings, [action.list]: next } }
        }

        default:
            return doc
    }
}

function markSaved(
    state: EditorState,
    { snapshot, theme, colors = theme, pages, settingsPatch }: Extract<EditorAction, { type: 'saved' }>,
): EditorState {
    // The colours are their own write (updateStoreColors), so each part is marked saved alone.
    const savedTheme = { ...(theme ? snapshot.theme : state.saved.theme) }
    if (colors) savedTheme.colors = snapshot.theme.colors
    else if (state.saved.theme.colors === undefined) delete savedTheme.colors
    else savedTheme.colors = state.saved.theme.colors
    const saved: EditorDoc = {
        theme: savedTheme,
        pages: pages ? snapshot.pages : state.saved.pages,
        settings: settingsPatch ? { ...state.saved.settings, ...settingsPatch } : state.saved.settings,
    }
    // The server stored the NORMALISED content (trimmed, numbers parsed). Adopt it in
    // the present too, or the editor would stay dirty over "500, 1000" vs [500, 1000].
    // Only for keys the merchant has not touched again since the save began.
    let present = state.present
    if (settingsPatch) {
        const settings = { ...present.settings }
        for (const [k, v] of Object.entries(settingsPatch)) {
            if (sameValue(present.settings[k], snapshot.settings[k])) settings[k] = v
        }
        present = { ...present, settings }
    }
    return { ...state, saved, present, lastKey: null, version: state.version + 1 }
}

/**
 * The section panel to show: `open` while it is still on the page the merchant opened.
 * When that page vanished (undo of an add, a delete) the Editor falls back to Home, and the
 * panel closes rather than edit Home's section at the same index.
 */
export function openSectionIndex(open: number | null, count: number, pageId: string, currentPage: string): number | null {
    if (open === null || pageId !== currentPage || open >= count) return null
    return open
}

/** The sections of page `pageId`, or [] for a page that does not exist (any more). */
export function sectionsOf(doc: EditorDoc, pageId: string): Section[] {
    return doc.pages.find((p) => p.id === pageId)?.sections ?? []
}

function withSections(doc: EditorDoc, pageId: string, sections: Section[]): EditorDoc {
    return { ...doc, pages: doc.pages.map((p) => (p.id === pageId ? { ...p, sections } : p)) }
}

function toWrite(p: EditorPage, position: number): PageWrite {
    return { id: p.id, slug: p.slug, title: p.title, position, isPublished: p.isPublished, showInNav: p.showInNav, sections: p.sections }
}

/**
 * What savePages must write to turn `saved` into `present`. Stored positions can have gaps
 * (seeded rows), so when the order or the set of pages changed EVERY page is sent with its
 * index as its position; otherwise only the pages whose content changed.
 */
export function pagesChanges(saved: EditorPage[], present: EditorPage[]): PagesChanges {
    const ids = present.map((p) => p.id)
    const deletes = saved.map((p) => p.id).filter((id) => !ids.includes(id))
    const reordered = saved.length !== present.length || saved.some((p, i) => p.id !== ids[i])
    const before = new Map(saved.map((p) => [p.id, p]))
    const upserts = present
        .map((p, i) => ({ p, i }))
        .filter(({ p }) => reordered || !sameValue(before.get(p.id), p))
        .map(({ p, i }) => toWrite(p, i))
    return { upserts, deletes }
}

/**
 * The stores.settings keys to write: those that differ from what was saved. The server
 * merges this onto the CURRENT row, so keys this tab never touched are never sent,
 * and a change saved from another screen meanwhile is not overwritten.
 */
export function settingsPatch(saved: Settings, current: Settings): Settings {
    const touched = [...new Set([...Object.keys(saved), ...Object.keys(current)])]
        .filter((k) => !sameValue(saved[k], current[k]))
    if (touched.length === 0) return {}

    const patch: Settings = {}
    for (const k of touched) patch[k] = current[k] ?? null
    return patch
}

export function isDocDirty(state: EditorState): boolean {
    return !sameValue(state.saved, state.present)
}

/**
 * Theme columns that changed. The columns cannot be empty, so a cleared field means
 * "back to the default" and sends the schema default.
 */
export function themePatch(
    saved: Record<string, unknown>,
    current: Record<string, unknown>,
    fields: readonly { id: string; default?: unknown }[],
): Record<string, string> {
    const patch: Record<string, string> = {}
    for (const f of fields) {
        const v = current[f.id]
        const blank = v === undefined || v === null || v === ''
        // Blank and never set: the column keeps its own default, nothing to send.
        if (blank && (saved[f.id] === undefined || saved[f.id] === null || saved[f.id] === '')) continue
        const value = blank ? f.default : v
        if (value === undefined) continue
        if (String(saved[f.id] ?? '') !== String(value)) patch[f.id] = String(value)
    }
    return patch
}

/**
 * Where the section at `index` is after `op`, or null if it was deleted. Keeps the
 * open section panel on the same section when the page is rearranged under it.
 */
export function remapIndex(index: number, op: SectionOp): number | null {
    switch (op.op) {
        case 'move':
            if (index === op.index) return op.to
            if (op.index < index && op.to >= index) return index - 1
            if (op.index > index && op.to <= index) return index + 1
            return index
        case 'delete':
            if (index === op.index) return null
            return op.index < index ? index - 1 : index
        case 'duplicate':
            return op.index < index ? index + 1 : index
        case 'add':
            return op.index <= index ? index + 1 : index
        default:
            return index
    }
}

/** Deep equality over plain JSON-ish data. Key order does not matter; undefined equals a missing key. */
export function sameValue(a: unknown, b: unknown): boolean {
    if (a === b) return true
    if (a == null && b == null) return true
    if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
    if (Array.isArray(a) !== Array.isArray(b)) return false
    if (Array.isArray(a)) {
        const bb = b as unknown[]
        return a.length === bb.length && a.every((v, i) => sameValue(v, bb[i]))
    }
    const ra = a as Record<string, unknown>
    const rb = b as Record<string, unknown>
    const keys = new Set([...Object.keys(ra), ...Object.keys(rb)])
    for (const k of keys) if (!sameValue(ra[k], rb[k])) return false
    return true
}
