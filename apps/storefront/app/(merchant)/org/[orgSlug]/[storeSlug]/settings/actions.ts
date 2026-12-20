'use server'

// Server actions for the web merchant settings pages. These replace direct
// anon-key table writes from the client (general/social/appearance settings)
// with cookie-WorkOS-session-authorized, service-role writes — the web analog of
// the mobile /api/mobile/* routes. Authorization reuses requireStoreAccess +
// canManage from @mcloud/merchant/stores.
import { getSession } from '@mcloud/auth/server'
import { createClient } from '@mcloud/db/server'
import type { Json, TablesUpdate } from '@mcloud/db/types'
import { canManage, requireStoreAccess } from '@mcloud/merchant/stores'
import { seedPageRows } from '@mcloud/merchant/seed-pages'
import { THEME_SCHEMA, isValidThemeValue } from '@/lib/theme-schema'
import { parseColorSystem } from '@/lib/color-logic'
import { SECTION_REGISTRY } from '@/lib/sections'
import { validateSectionTypes } from './section-validate'
import { planPagesSave, type PageWrite, type PagesChanges } from './pages-save-logic'
import { parseContactEmail, withContactEmail } from './general/contact-email-logic'
import { withGuestCheckout } from '@/lib/guest-checkout-logic'
import { newOverPlan, refusalMessage } from '@/lib/section-plans'
import { getStorePlan } from '@mcloud/merchant/plans-server'
import { revalidateStore } from '@/lib/revalidate-store'
import { adoptionWrites, isStoreThemeId, themeDef, themeRowForAdoption } from '@/lib/store-themes'

type ActionResult = { error: string | null }

/** Fields the settings pages are allowed to change on the store record. */
type StoreSettingsPatch = Pick<
    TablesUpdate<'stores'>,
    'name' | 'description' | 'currency' | 'timezone' | 'is_active' | 'settings' | 'logo_url' | 'icon_url'
>

export const userId = async () => {
    const session = await getSession()
    if (!session?.user) return null
    return session.user.id
}

/**
 * Write a site's theme. Owner/admin only, service-role, and whitelisted against
 * THEME_SCHEMA rather than a hand-maintained list, so the form and the validator
 * cannot drift. Values are interpolated into CSS custom properties on the
 * storefront, so an unvalidated string is stored XSS across every visitor.
 */
export async function updateStoreTheme(
    slug: string,
    values: Record<string, string>,
): Promise<ActionResult> {
    const session = await getSession()
    if (!session?.user) return { error: 'Not signed in' }

    const access = await requireStoreAccess(slug, session.user.id)
    if (access.error) return { error: 'Site not found' }
    if (!canManage(access.role)) return { error: 'Not authorized' }

    const update: Record<string, string> = {}
    for (const [id, value] of Object.entries(values)) {
        const field = THEME_SCHEMA.find((f) => f.id === id)
        if (!field) continue                      // not ours to write
        if (!isValidThemeValue(id, value)) {
            return { error: `That is not a valid value for ${field.label}.` }
        }
        update[id] = value
    }
    if (Object.keys(update).length === 0) return { error: null }

    const supabase = await createClient()
    const { error } = await supabase
        .from('store_themes')
        .upsert(
            { store_id: access.storeId, ...update, updated_at: new Date().toISOString() },
            { onConflict: 'store_id' },
        )
    if (!error) revalidateStore(slug)
    return { error: error ? error.message : null }
}

/**
 * Write a store's palette, colour schemes and page/header/footer schemes. Owner/admin
 * only. The value is written into a <style> on every visitor's page, so it is stored
 * only as parseColorSystem returns it: 6-digit hex colours and slug ids, nothing else.
 */
export async function updateStoreColors(slug: string, colors: unknown): Promise<ActionResult> {
    const session = await getSession()
    if (!session?.user) return { error: 'Not signed in' }

    const access = await requireStoreAccess(slug, session.user.id)
    if (access.error) return { error: 'Site not found' }
    if (!canManage(access.role)) return { error: 'Not authorized' }

    const parsed = parseColorSystem(colors)
    if (!parsed) return { error: 'Those colours could not be saved.' }

    const supabase = await createClient()
    const { error } = await supabase
        .from('store_themes')
        .upsert(
            { store_id: access.storeId, colors: parsed as unknown as Json, updated_at: new Date().toISOString() },
            { onConflict: 'store_id' },
        )
    if (!error) revalidateStore(slug)
    return { error: error ? error.message : null }
}

/**
 * Update mutable store fields. Used by general settings (name/description/
 * currency/timezone/is_active) and social settings (settings jsonb). Only an
 * owner/admin of the store may write; the store is resolved by slug and the write
 * is scoped to it.
 */
export async function updateStoreSettings(
    slug: string,
    patch: StoreSettingsPatch,
): Promise<ActionResult> {
    const session = await getSession()
    if (!session?.user) return { error: 'Not signed in' }

    const access = await requireStoreAccess(slug, session.user.id)
    if (access.error) return { error: 'Store not found' }
    if (!canManage(access.role)) return { error: 'Not authorized' }

    // Whitelist the fields so a caller can't smuggle other columns through.
    const update: StoreSettingsPatch = {}
    if (patch.name !== undefined) update.name = patch.name
    if (patch.description !== undefined) update.description = patch.description
    if (patch.currency !== undefined) update.currency = patch.currency
    if (patch.timezone !== undefined) update.timezone = patch.timezone
    if (patch.is_active !== undefined) update.is_active = patch.is_active
    if (patch.settings !== undefined) update.settings = patch.settings
    if (patch.logo_url !== undefined) update.logo_url = patch.logo_url
    if (patch.icon_url !== undefined) update.icon_url = patch.icon_url

    const supabase = await createClient()
    const { error } = await supabase.from('stores').update(update).eq('id', access.storeId)
    if (!error) revalidateStore(slug)
    return { error: error ? error.message : null }
}

/**
 * Merge `patch` into stores.settings, key by key, onto the row as it is NOW. The
 * Editor sends only the keys it changed, so a setting saved from another screen (or
 * another tab) since the Editor loaded is not overwritten with a stale copy.
 */
export async function patchStoreSettings(
    slug: string,
    patch: Record<string, unknown>,
): Promise<ActionResult> {
    const session = await getSession()
    if (!session?.user) return { error: 'Not signed in' }

    const access = await requireStoreAccess(slug, session.user.id)
    if (access.error) return { error: 'Store not found' }
    if (!canManage(access.role)) return { error: 'Not authorized' }

    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return { error: 'Nothing to save' }
    if (Object.keys(patch).length === 0) return { error: null }

    const supabase = await createClient()
    const { data: row, error: readError } = await supabase
        .from('stores')
        .select('settings')
        .eq('id', access.storeId)
        .single()
    if (readError) return { error: readError.message }

    const current =
        row?.settings && typeof row.settings === 'object' && !Array.isArray(row.settings)
            ? (row.settings as Record<string, unknown>)
            : {}
    const { error } = await supabase
        .from('stores')
        .update({ settings: { ...current, ...patch } as never })
        .eq('id', access.storeId)
    if (!error) revalidateStore(slug)
    return { error: error ? error.message : null }
}

/**
 * Set or clear the store's public contact email (settings.contact.email), which the
 * checkout links to. Validated here, merged onto the row as it is now. Owner/admin only.
 */
export async function updateContactEmail(slug: string, input: string): Promise<ActionResult> {
    const session = await getSession()
    if (!session?.user) return { error: 'Not signed in' }

    const access = await requireStoreAccess(slug, session.user.id)
    if (access.error) return { error: 'Store not found' }
    if (!canManage(access.role)) return { error: 'Not authorized' }

    const parsed = parseContactEmail(input)
    if ('error' in parsed) return { error: parsed.error }

    const supabase = await createClient()
    const { data: row, error: readError } = await supabase
        .from('stores')
        .select('settings')
        .eq('id', access.storeId)
        .single()
    if (readError) return { error: readError.message }

    const { error } = await supabase
        .from('stores')
        .update({ settings: withContactEmail(row?.settings, parsed.email) as Json })
        .eq('id', access.storeId)
    if (!error) revalidateStore(slug)
    return { error: error ? error.message : null }
}

/**
 * Turn guest checkout on or off (settings.checkout.guestCheckout). On by default; when off, only
 * signed-in shoppers can order. Merged onto the row as it is now. Owner/admin only.
 */
export async function updateGuestCheckout(slug: string, allowed: boolean): Promise<ActionResult> {
    const session = await getSession()
    if (!session?.user) return { error: 'Not signed in' }

    const access = await requireStoreAccess(slug, session.user.id)
    if (access.error) return { error: 'Store not found' }
    if (!canManage(access.role)) return { error: 'Not authorized' }
    if (typeof allowed !== 'boolean') return { error: 'Invalid value' }

    const supabase = await createClient()
    const { data: row, error: readError } = await supabase
        .from('stores')
        .select('settings')
        .eq('id', access.storeId)
        .single()
    if (readError) return { error: readError.message }

    const { error } = await supabase
        .from('stores')
        .update({ settings: withGuestCheckout(row?.settings, allowed) as Json })
        .eq('id', access.storeId)
    return { error: error ? error.message : null }
}

/**
 * Switch a store to another layout (the dashboard's Update button). Writes
 * settings.themeId, and the theme's default colours only for a store still on the
 * untouched Classic look, so a merchant's own colours always survive
 * (lib/store-themes.ts adoptionWrites). Owner/admin only.
 */
export async function adoptTheme(slug: string, themeId: string): Promise<ActionResult> {
    const session = await getSession()
    if (!session?.user) return { error: 'Not signed in' }

    const access = await requireStoreAccess(slug, session.user.id)
    if (access.error) return { error: 'Store not found' }
    if (!canManage(access.role)) return { error: 'Not authorized' }
    if (!isStoreThemeId(themeId) || !themeDef(themeId).released) return { error: 'That design is not available yet.' }

    const supabase = await createClient()
    const [{ data: store, error: storeError }, themeRead] = await Promise.all([
        supabase.from('stores').select('settings').eq('id', access.storeId).single(),
        supabase.from('store_themes').select('*').eq('store_id', access.storeId).maybeSingle(),
    ])
    const themeRow = themeRowForAdoption(themeRead)
    if (storeError || !store || !themeRow) return { error: 'Could not read your store. Nothing was changed. Try again.' }

    const current =
        store.settings && typeof store.settings === 'object' && !Array.isArray(store.settings)
            ? (store.settings as Record<string, unknown>)
            : {}
    // The old colour mode decides how a store's unsaved colours convert (forced dark is its own look).
    const colorMode = typeof current.colorMode === 'string' ? current.colorMode : null
    const writes = adoptionWrites(themeRow, themeId, colorMode)

    // Layout first: if the colour write then fails, the store has its new layout in its
    // existing colours, never new colours on the old layout.
    const { error } = await supabase
        .from('stores')
        .update({ settings: { ...current, ...writes.settingsPatch } as never })
        .eq('id', access.storeId)
    if (error) return { error: 'Could not switch your design. Try again.' }

    if (writes.themeValues) {
        const values: Record<string, string> = {}
        for (const [id, value] of Object.entries(writes.themeValues)) {
            // Presets are ours, but they still land in CSS: same whitelist as every theme write.
            if (THEME_SCHEMA.some((f) => f.id === id) && isValidThemeValue(id, value)) values[id] = value
        }
        const colors = parseColorSystem(writes.colors)
        const { error } = await supabase
            .from('store_themes')
            .upsert({
                store_id: access.storeId, ...values,
                ...(colors ? { colors: colors as unknown as Json } : {}),
                updated_at: new Date().toISOString(),
            }, { onConflict: 'store_id' })
        if (error) {
            revalidateStore(slug)
            return { error: 'Your new design is on, but its colours could not be applied. Pick a preset in the Editor.' }
        }
    }

    revalidateStore(slug)
    return { error: null }
}

/** The page's stored sections, or [] when it has no row yet. */
async function storedSections(supabase: Awaited<ReturnType<typeof createClient>>, storeId: string, pageSlug: string) {
    const { data: page } = await supabase
        .from('pages')
        .select('id, sections')
        .eq('store_id', storeId)
        .eq('slug', pageSlug)
        .maybeSingle()
    return { page, stored: (Array.isArray(page?.sections) ? page.sections : []) as { type: string; settings?: Record<string, unknown> }[] }
}

/**
 * Would saving these sections add something above the store's plan? The Editor asks before any
 * of Save's writes, so a refused Save writes nothing; updatePageSections enforces the same rule.
 */
export async function checkSectionsPlan(
    slug: string,
    pageSlug: string,
    sections: { type: string; settings?: Record<string, unknown> }[],
): Promise<ActionResult & { needsPlan?: boolean }> {
    const session = await getSession()
    if (!session?.user) return { error: 'Not signed in' }
    const access = await requireStoreAccess(slug, session.user.id)
    if (access.error) return { error: 'Site not found' }
    if (!canManage(access.role)) return { error: 'Not authorized' }
    if (!Array.isArray(sections)) return { error: 'Nothing to save' }

    const supabase = await createClient()
    const { stored } = await storedSections(supabase, access.storeId, pageSlug)
    const refused = newOverPlan(sections, stored, await getStorePlan(access.storeId), SECTION_REGISTRY)
    return refused ? { error: refusalMessage(refused), needsPlan: true } : { error: null }
}

/**
 * Replace a page's section list: the Editor's add, remove, reorder and section
 * copy. Section TYPES are checked against the registry (or the stored page, for a
 * retired type), so a stale or hostile tab cannot inject an arbitrary type.
 *
 * A store created before pages were seeded has no row yet (the storefront renders
 * the vertical's defaults), so the first save creates it.
 */
export async function updatePageSections(
    slug: string,
    pageSlug: string,
    sections: { type: string; settings?: Record<string, unknown> }[],
): Promise<ActionResult> {
    const session = await getSession()
    if (!session?.user) return { error: 'Not signed in' }

    const access = await requireStoreAccess(slug, session.user.id)
    if (access.error) return { error: 'Site not found' }
    if (!canManage(access.role)) return { error: 'Not authorized' }
    if (!Array.isArray(sections)) return { error: 'Nothing to save' }

    const supabase = await createClient()

    const { page, stored } = await storedSections(supabase, access.storeId, pageSlug)
    // Paid sections and layouts: only what is NEW above the plan is refused (lib/section-plans.ts).
    const refused = newOverPlan(sections, stored, await getStorePlan(access.storeId), SECTION_REGISTRY)
    if (refused) return { error: refusalMessage(refused) }

    if (!page) {
        if (!validateSectionTypes(sections, [], Object.keys(SECTION_REGISTRY))) {
            return { error: 'That section type is not allowed. Reload and try again.' }
        }
        const seed = seedPageRows(access.storeId).find((r) => r.slug === pageSlug)
        if (!seed) return { error: 'Page not found' }
        const { error } = await supabase
            .from('pages')
            .insert({ ...seed, sections: sections as never })
        if (!error) revalidateStore(slug)
        return { error: error ? error.message : null }
    }

    if (!validateSectionTypes(sections, stored, Object.keys(SECTION_REGISTRY))) {
      return { error: 'That section type is not allowed. Reload and try again.' }
    }

    const { error } = await supabase
        .from('pages')
        .update({ sections: sections as never, updated_at: new Date().toISOString() })
        .eq('id', page.id)
    if (!error) revalidateStore(slug)
    return { error: error ? error.message : null }
}

/** A pages row as the Editor and planPagesSave see it. */
function toPageWrite(r: { id: string; slug: string; title: string; position: number; is_published: boolean; show_in_nav: boolean; sections: unknown }): PageWrite {
    return {
        id: r.id, slug: r.slug, title: r.title, position: r.position,
        isPublished: r.is_published, showInNav: r.show_in_nav,
        sections: Array.isArray(r.sections) ? (r.sections as PageWrite['sections']) : [],
    }
}

function toRow(p: PageWrite) {
    return {
        slug: p.slug, title: p.title.trim(), position: p.position,
        is_published: p.isPublished, show_in_nav: p.showInNav,
        sections: p.sections as unknown as Json,
    }
}

/**
 * Save the Editor's pages: new, changed and removed pages in one call. The whole next state
 * is validated first (planPagesSave: Home rules, addresses, section types, the page limit and
 * paid sections), so a refused save writes nothing. The writes themselves are separate
 * statements; the first failure stops the rest and is returned.
 */
export async function savePages(slug: string, changes: PagesChanges): Promise<ActionResult & { needsPlan?: boolean }> {
    const session = await getSession()
    if (!session?.user) return { error: 'Not signed in' }
    const access = await requireStoreAccess(slug, session.user.id)
    if (access.error) return { error: 'Site not found' }
    if (!canManage(access.role)) return { error: 'Not authorized' }
    if (!changes || !Array.isArray(changes.upserts) || !Array.isArray(changes.deletes)) return { error: 'Nothing to save' }

    const supabase = await createClient()
    const { data: rows, error: readError } = await supabase
        .from('pages')
        .select('id, slug, title, position, is_published, show_in_nav, sections')
        .eq('store_id', access.storeId)
    if (readError) return { error: 'Could not read your pages. Try again.' }

    const plan = planPagesSave({
        stored: (rows ?? []).map(toPageWrite),
        changes,
        plan: await getStorePlan(access.storeId),
        registry: SECTION_REGISTRY,
        knownTypes: Object.keys(SECTION_REGISTRY),
    })
    if (plan.error !== null) return plan

    let wrote = false
    try {
        if (plan.deletes.length) {
            const { error } = await supabase.from('pages').delete()
                .in('id', plan.deletes).eq('store_id', access.storeId).neq('slug', '')
            if (error) return { error: error.message }
            wrote = true
        }
        const now = new Date().toISOString()
        for (const p of plan.updates) {
            const { error } = await supabase.from('pages')
                .update({ ...toRow(p), updated_at: now })
                .eq('id', p.id).eq('store_id', access.storeId)
            if (error) return { error: error.message }
            wrote = true
        }
        if (plan.inserts.length) {
            const { error } = await supabase.from('pages')
                .insert(plan.inserts.map((p) => ({ id: p.id, store_id: access.storeId, ...toRow(p) })))
            if (error) return { error: error.message }
            wrote = true
        }
    } finally {
        if (wrote) revalidateStore(slug)
    }
    return { error: null }
}
