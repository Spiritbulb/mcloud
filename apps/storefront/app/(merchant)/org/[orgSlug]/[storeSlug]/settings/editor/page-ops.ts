// The Editor's pages and what can be done to them. Pure: the reducer applies these
// (editor-state.ts), savePages enforces the same rules on the server (pages-save-logic.ts).
//
// The array order IS the page order: Home is always first, and a page's position is its index.
import { slugFromTitle, uniqueSlug } from '@/lib/page-slug-logic'
import type { Section } from './section-ops'

export type EditorPage = {
    /** The row id; a new page gets a fresh uuid in the browser, and keeps it when saved. */
    id: string
    /** '' is Home; anything else is served at /p/<slug>. */
    slug: string
    title: string
    isPublished: boolean
    showInNav: boolean
    sections: Section[]
}

export type PageOp =
    | { op: 'add'; page: EditorPage }
    | { op: 'duplicate'; id: string; newId: string }
    | { op: 'delete'; id: string }
    | { op: 'move'; id: string; to: number }
    | { op: 'rename'; id: string; title: string }
    | { op: 'reslug'; id: string; slug: string }
    | { op: 'publish'; id: string; published: boolean }
    | { op: 'menu'; id: string; inNav: boolean }

/** Sections whose content lives in stores.settings, so they look the same on every page. */
export const STORE_WIDE_SECTIONS: readonly string[] = ['hero', 'gallery']

const isHome = (p: EditorPage) => p.slug === ''

function patch(pages: EditorPage[], i: number, change: Partial<EditorPage>): EditorPage[] {
    const page = pages[i]
    if ((Object.keys(change) as (keyof EditorPage)[]).every((k) => page[k] === change[k])) return pages
    const next = [...pages]
    next[i] = { ...page, ...change }
    return next
}

/** Apply `op`; the same array back when nothing changes (unknown id, or a rule for Home). */
export function applyPageOp(pages: EditorPage[], op: PageOp): EditorPage[] {
    if (op.op === 'add') return [...pages, op.page]

    const i = pages.findIndex((p) => p.id === op.id)
    if (i < 0) return pages
    const page = pages[i]

    switch (op.op) {
        case 'rename':
            return patch(pages, i, { title: op.title })
        case 'reslug':
            return isHome(page) ? pages : patch(pages, i, { slug: op.slug })
        case 'publish':
            if (isHome(page)) return pages
            return patch(pages, i, { isPublished: op.published, showInNav: op.published })
        case 'menu':
            return isHome(page) ? pages : patch(pages, i, { showInNav: op.inNav })
        case 'delete':
            return isHome(page) ? pages : pages.filter((p) => p.id !== op.id)
        case 'move': {
            if (isHome(page) || !Number.isInteger(op.to) || op.to < 1 || op.to >= pages.length || op.to === i) return pages
            const next = [...pages]
            next.splice(i, 1)
            next.splice(op.to, 0, page)
            return next
        }
        case 'duplicate': {
            if (isHome(page)) return pages
            const title = `${page.title} copy`
            const copy: EditorPage = {
                ...structuredClone(page),
                id: op.newId,
                title,
                slug: uniqueSlug(slugFromTitle(title), pages.map((p) => p.slug)),
                isPublished: false,
                showInNav: false,
            }
            return [...pages.slice(0, i + 1), copy, ...pages.slice(i + 1)]
        }
    }
}

/** The page to keep open after a change: the same one if it still exists, else Home. */
/**
 * Where a `move` op must send page `id` to swap it with its neighbour (-1 above, +1 below)
 * among the pages in the same menu group, as the Menu view lists them. Null when there is
 * no such neighbour, or the move would pass Home, which is always first.
 */
export function menuMoveTo(pages: EditorPage[], id: string, dir: -1 | 1): number | null {
    const page = pages.find((p) => p.id === id)
    if (!page || isHome(page)) return null
    const group = pages.filter((p) => p.showInNav === page.showInNav)
    const neighbour = group[group.indexOf(page) + dir]
    if (!neighbour || isHome(neighbour)) return null
    return pages.indexOf(neighbour)
}

export function currentPageAfter(pages: EditorPage[], current: string): string {
    if (pages.some((p) => p.id === current)) return current
    return (pages.find(isHome) ?? pages[0])?.id ?? current
}

/** A pages row as the Editor's loader reads it. */
export type PageRowForEditor = {
    id: string
    slug: string
    title: string
    position: number
    is_published: boolean
    show_in_nav: boolean
    sections: unknown
}

/**
 * The Editor's pages from the store's rows: Home first, then by position. A store with no
 * Home row (or an empty one) starts from `homeDefaults`, which is what its storefront renders;
 * the first save writes the row.
 */
export function editorPagesFrom(rows: PageRowForEditor[], homeDefaults: Section[], newId: () => string): EditorPage[] {
    const pages = [...rows]
        .sort((a, b) => (a.slug === '' ? -1 : b.slug === '' ? 1 : a.position - b.position))
        .map((r): EditorPage => ({
            id: r.id, slug: r.slug, title: r.title,
            isPublished: r.is_published, showInNav: r.show_in_nav,
            sections: Array.isArray(r.sections) ? (r.sections as Section[]) : [],
        }))
    const home = pages.find(isHome)
    if (!home) return [{ id: newId(), slug: '', title: 'Home', isPublished: true, showInNav: true, sections: homeDefaults }, ...pages]
    if (home.sections.length === 0) home.sections = homeDefaults
    return pages
}

/**
 * A new page from a page template: a draft, out of the menu, its address made from the title.
 * Each section starts from `seed` (its schema defaults) with the template's copy laid on top.
 */
export function pageFromTemplate(
    template: { title: string; sections: { type: string; settings?: Record<string, unknown> }[] },
    title: string,
    taken: readonly string[],
    id: string,
    seed: (type: string) => Section,
): EditorPage {
    const name = title.trim() || template.title
    return {
        id,
        title: name,
        slug: uniqueSlug(slugFromTitle(name), taken),
        isPublished: false,
        showInNav: false,
        sections: template.sections.map((t) => {
            const base = seed(t.type)
            return { type: t.type, settings: { ...base.settings, ...t.settings } }
        }),
    }
}
