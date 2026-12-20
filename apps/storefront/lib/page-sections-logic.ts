// Which sections a store page renders. Pure: store-home.tsx reads the rows and the
// Editor's draft, this decides.

/**
 * `stored` is the page row's sections (null: no row, or not visible to this request).
 * `draft` is the Editor's unsaved list, passed only for a verified preview.
 * Home falls back to the vertical's defaults; any other page without sections is not
 * found (null), so the route 404s.
 */
export function pageSections<S>({
    pageSlug, stored, draft, homeDefaults,
}: {
    pageSlug: string
    stored: S[] | null
    draft: S[] | null
    homeDefaults: S[]
}): S[] | null {
    if (draft) return draft
    if (stored?.length) return stored
    return pageSlug === '' ? homeDefaults : null
}
