// lib/font-catalog-logic.ts
// The fonts the Editor's font picker offers, grouped the way Squarespace, Wix and Canva
// group theirs, and the search over them. Any other Google Font can still be typed in:
// the catalogue is a shortlist, not a limit. Pure, so it is unit-testable.

export type FontCategory = 'sans' | 'serif' | 'display' | 'handwriting' | 'mono'

export const FONT_CATEGORIES: readonly { id: FontCategory; label: string }[] = [
  { id: 'sans', label: 'Sans serif' },
  { id: 'serif', label: 'Serif' },
  { id: 'display', label: 'Display' },
  { id: 'handwriting', label: 'Handwriting' },
  { id: 'mono', label: 'Monospace' },
]

/** Every name here is a Google Fonts family (checked by hand against fonts.google.com). */
export const FONT_CATALOG: Readonly<Record<FontCategory, readonly string[]>> = {
  sans: [
    'Inter', 'DM Sans', 'Poppins', 'Montserrat', 'Lato', 'Open Sans', 'Roboto', 'Nunito', 'Work Sans',
    'Raleway', 'Quicksand', 'Space Grotesk', 'Archivo', 'IBM Plex Sans', 'Source Sans 3', 'Manrope',
    'Outfit', 'Plus Jakarta Sans', 'Figtree', 'Rubik', 'Karla', 'Mulish', 'Josefin Sans', 'Barlow',
    'Lexend', 'Urbanist', 'Sora', 'Albert Sans',
  ],
  serif: [
    'Playfair Display', 'Lora', 'Merriweather', 'Libre Baskerville', 'Cormorant Garamond', 'EB Garamond',
    'Source Serif 4', 'Fraunces', 'Crimson Pro', 'DM Serif Display', 'Libre Caslon Text', 'Spectral',
    'Bitter', 'Noto Serif', 'Cormorant', 'Instrument Serif', 'Young Serif', 'Newsreader',
  ],
  display: [
    'Archivo Black', 'Bebas Neue', 'Oswald', 'Anton', 'Abril Fatface', 'Syne', 'Righteous', 'Bricolage Grotesque',
    'Alfa Slab One', 'Unbounded', 'Chewy', 'Bungee',
  ],
  handwriting: [
    'Caveat', 'Dancing Script', 'Pacifico', 'Great Vibes', 'Satisfy', 'Kalam', 'Shadows Into Light', 'Sacramento',
  ],
  mono: ['JetBrains Mono', 'IBM Plex Mono', 'Space Mono', 'DM Mono', 'Fira Code'],
}

/** What a font field may hold: a plain family name (the storefront's fonts.ts accepts the same). */
export const FONT_NAME = /^[A-Za-z0-9 ]{1,60}$/

/** The typed text as a usable family name, or null. */
export function typedFontName(raw: string): string | null {
  const name = raw.trim().replace(/\s+/g, ' ')
  return FONT_NAME.test(name) ? name : null
}

export type FontGroup = { id: FontCategory; label: string; fonts: string[] }

/**
 * The catalogue filtered by a search, in category order, empty groups dropped. A name
 * matches when every word of the query starts a word of the name ("play disp" finds
 * Playfair Display), or the query appears inside it.
 */
export function searchFonts(query: string): FontGroup[] {
  const q = query.trim().toLowerCase()
  const words = q.split(/\s+/).filter(Boolean)
  const matches = (name: string) => {
    if (!q) return true
    const n = name.toLowerCase()
    if (n.includes(q)) return true
    const parts = n.split(' ')
    return words.every((w) => parts.some((p) => p.startsWith(w)))
  }
  return FONT_CATEGORIES
    .map((c) => ({ id: c.id, label: c.label, fonts: FONT_CATALOG[c.id].filter(matches) }))
    .filter((g) => g.fonts.length > 0)
}

/** Is this name in the catalogue (any case)? */
export function inCatalog(name: string): boolean {
  const n = name.trim().toLowerCase()
  return FONT_CATEGORIES.some((c) => FONT_CATALOG[c.id].some((f) => f.toLowerCase() === n))
}
