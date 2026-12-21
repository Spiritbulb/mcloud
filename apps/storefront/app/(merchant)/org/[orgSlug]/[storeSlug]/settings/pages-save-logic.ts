// What a Save of the Editor's pages may write. Pure: savePages (actions.ts) reads the
// stored rows, this validates the whole next state and says what to insert, update and
// delete, and the action writes it. Kept free of the storefront module graph so the
// node test runner can load it.
import { PLAN_LIMITS, limitMessage, type Plan } from '@mcloud/merchant/plans'
import { isValidPageSlug } from '@/lib/page-slug-logic'
import { newOverPlan, refusalMessage, type PlanRegistry } from '@/lib/section-plans'
import { validateSectionTypes } from './section-validate'

export type PageWrite = {
    id: string
    slug: string
    title: string
    position: number
    isPublished: boolean
    showInNav: boolean
    sections: { type: string; settings?: Record<string, unknown> }[]
}

/** What the Editor sends: changed or new pages, and ids of pages removed. */
export type PagesChanges = { upserts: PageWrite[]; deletes: string[] }

/** A stored row, mapped to the same shape. */
export type StoredPage = PageWrite

export type SavePlan =
    | { error: string; needsPlan?: boolean }
    | { error: null; inserts: PageWrite[]; updates: PageWrite[]; deletes: string[] }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const TITLE_MAX = 80

export function planPagesSave({
    stored, changes, plan, registry, knownTypes, foreignIds = [],
}: {
    stored: StoredPage[]
    changes: PagesChanges
    plan: Plan
    registry: PlanRegistry
    knownTypes: readonly string[]
    /** Ids of new pages that already exist as rows of ANOTHER store (the action looks them up). */
    foreignIds?: readonly string[]
}): SavePlan {
    const byId = new Map(stored.map((p) => [p.id, p]))
    const storedHome = stored.find((p) => p.slug === '')

    // Only this store's pages can be deleted, and never Home.
    if (storedHome && changes.deletes.includes(storedHome.id)) return { error: 'Home cannot be deleted.' }
    const deletes = [...new Set(changes.deletes)].filter((id) => byId.has(id))

    const upserts = new Map<string, PageWrite>()
    for (const p of changes.upserts) {
        if (typeof p?.id !== 'string' || !UUID.test(p.id) || foreignIds.includes(p.id)) {
            return { error: 'That page could not be saved. Reload and try again.' }
        }
        if (typeof p.isPublished !== 'boolean' || typeof p.showInNav !== 'boolean' || !Number.isInteger(p.position) || p.position < 0) {
            return { error: 'That page could not be saved. Reload and try again.' }
        }
        if (deletes.includes(p.id)) return { error: 'That page was removed. Reload and try again.' }
        upserts.set(p.id, p)
    }

    // The whole next state: stored, minus deletes, with upserts applied; then new pages.
    const next: PageWrite[] = [
        ...stored.filter((p) => !deletes.includes(p.id)).map((p) => upserts.get(p.id) ?? p),
        ...[...upserts.values()].filter((p) => !byId.has(p.id)),
    ]

    // Home: exactly one, the stored one, first, published and in the menu.
    const homes = next.filter((p) => p.slug === '')
    if (homes.length !== 1) return { error: 'A site has exactly one home page.' }
    const home = homes[0]
    if (storedHome && home.id !== storedHome.id) return { error: 'The home page address cannot change.' }
    if (!home.isPublished || !home.showInNav) return { error: 'The home page is always published and in the menu.' }

    // Whole-site rules over every page; per-page rules only over the pages this save writes,
    // so an odd row the merchant is not touching (an old address, say) never blocks a save.
    const slugs = new Set<string>()
    for (const p of next) {
        if (slugs.has(p.slug)) return { error: `Two pages have the address /p/${p.slug}.` }
        slugs.add(p.slug)
    }
    for (const p of next) {
        if (!upserts.has(p.id)) continue
        if (p === home ? p.position !== 0 : p.position < 1) return { error: 'The home page always comes first.' }
        if (typeof p.title !== 'string' || !p.title.trim() || p.title.length > TITLE_MAX) {
            return { error: 'Every page needs a title of up to 80 characters.' }
        }
        if (p !== home && !isValidPageSlug(p.slug)) {
            return { error: `"${p.slug}" cannot be a page address. Use lowercase letters, numbers and hyphens.` }
        }
        if (!Array.isArray(p.sections) || p.sections.length === 0) return { error: 'A page needs at least one section.' }
        if (!validateSectionTypes(p.sections, byId.get(p.id)?.sections ?? [], knownTypes)) {
            return { error: 'That section type is not allowed. Reload and try again.' }
        }
    }

    // Rows are updated one at a time, so an update may not take an address another stored
    // page still holds at that moment (the unique index would refuse it half way).
    const updates = [...upserts.values()].filter((p) => byId.has(p.id))
    for (const u of updates) {
        const was = byId.get(u.id)!
        if (u.slug === was.slug) continue
        const holder = stored.find((p) => p.id !== u.id && p.slug === u.slug && !deletes.includes(p.id))
        if (holder) return { error: 'Two pages swapped addresses. Change one, save, then change the other.' }
    }

    // Plan: only growth above the limit is refused, so a downgraded store keeps its pages.
    const limit = PLAN_LIMITS[plan].pages
    if (next.length > limit && next.length > stored.length) {
        return { error: limitMessage(plan, 'pages', limit), needsPlan: true }
    }
    // Paid sections across the whole site: moving one between pages is not new, copying is.
    const refused = newOverPlan(next.flatMap((p) => p.sections), stored.flatMap((p) => p.sections), plan, registry)
    if (refused) return { error: refusalMessage(refused), needsPlan: true }

    return {
        error: null,
        inserts: [...upserts.values()].filter((p) => !byId.has(p.id)),
        updates,
        deletes,
    }
}
