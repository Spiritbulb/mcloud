// A store page's address: /p/<slug>. Pure and client-safe; the Editor and savePages share it.

const MAX = 60
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/

/** A page address from its title: "Café & Crème" -> "cafe-creme". Never empty. */
export function slugFromTitle(title: string): string {
    const slug = title
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, MAX)
        .replace(/-+$/, '')
    return slug || 'page'
}

/** Lowercase letters, digits and single hyphens, 1 to 60 characters. */
export function isValidPageSlug(slug: string): boolean {
    return slug.length <= MAX && SLUG.test(slug)
}

/** `base`, or `base-2`, `base-3` ... whichever is not taken. */
export function uniqueSlug(base: string, taken: readonly string[]): string {
    const used = new Set(taken)
    if (!used.has(base)) return base
    for (let n = 2; ; n++) {
        const suffix = `-${n}`
        const candidate = `${base.slice(0, MAX - suffix.length).replace(/-+$/, '')}${suffix}`
        if (!used.has(candidate)) return candidate
    }
}

/** Why `slug` cannot be a page's address (`taken`: the other pages' addresses), or null. */
export function addressError(slug: string, taken: readonly string[]): string | null {
    if (!isValidPageSlug(slug)) return 'Use lowercase letters, numbers and single hyphens, up to 60 characters.'
    if (taken.includes(slug)) return 'Another page already uses this address.'
    return null
}
