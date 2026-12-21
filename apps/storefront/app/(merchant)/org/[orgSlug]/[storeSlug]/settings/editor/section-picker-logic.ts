// How the Add section picker groups and finds sections: by what the merchant wants the
// section to do, not by what it is called.

export type PickerGroup = { id: string; title: string; types: readonly string[] }

export const PICKER_GROUPS: readonly PickerGroup[] = [
    { id: 'sell', title: 'Sell', types: ['featured', 'all-products', 'collections', 'shop-look', 'promo', 'services'] },
    { id: 'story', title: 'Tell your story', types: ['hero', 'story', 'columns', 'video', 'gallery'] },
    { id: 'trust', title: 'Build trust', types: ['testimonials', 'logos', 'faq'] },
    { id: 'contact', title: 'Get in touch', types: ['contact', 'location', 'signup'] },
]

export type PickerChoice = { type: string; label: string; description?: string }

/** Lower-cased, accents and punctuation dropped, so "FAQ" finds "faq" and "e-mail" finds "email". */
function norm(s: string): string {
    return s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, '')
}

/** Extra words a merchant might search for, per section type. */
const ALSO: Record<string, string> = {
    hero: 'banner slideshow header top',
    featured: 'products best sellers',
    'all-products': 'catalog shop grid',
    collections: 'categories',
    'shop-look': 'lookbook tagged photo',
    promo: 'sale discount offer countdown code',
    story: 'about us',
    columns: 'why us how it works steps features',
    video: 'youtube tiktok reels',
    gallery: 'photos images instagram',
    testimonials: 'reviews quotes',
    logos: 'brands press partners',
    faq: 'questions answers help',
    contact: 'whatsapp call phone order',
    location: 'map address hours directions',
    signup: 'newsletter email list subscribe',
    services: 'book booking appointments',
}

/**
 * The picker's groups with the choices in each, in group order. Every choice appears in
 * exactly one group: a type no group lists goes in a last "More" group. With `query`, only
 * choices whose name, description or related words contain every word of it; empty groups
 * are dropped.
 */
export function pickerGroups<C extends PickerChoice>(choices: readonly C[], query = ''): { id: string; title: string; choices: C[] }[] {
    const words = norm(query).split(/\s+/).filter(Boolean)
    const matches = (c: C) => {
        if (!words.length) return true
        const hay = norm(`${c.label} ${c.description ?? ''} ${c.type} ${ALSO[c.type] ?? ''}`)
        return words.every((w) => hay.includes(w))
    }
    const byType = new Map(choices.map((c) => [c.type, c]))
    const placed = new Set<string>()
    const groups = PICKER_GROUPS.map((g) => {
        const list = g.types.map((t) => byType.get(t)).filter((c): c is C => !!c)
        list.forEach((c) => placed.add(c.type))
        return { id: g.id, title: g.title, choices: list.filter(matches) }
    })
    const rest = choices.filter((c) => !placed.has(c.type))
    groups.push({ id: 'more', title: 'More', choices: rest.filter(matches) })
    return groups.filter((g) => g.choices.length > 0)
}
