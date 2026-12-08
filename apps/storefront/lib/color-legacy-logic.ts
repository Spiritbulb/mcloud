// Converts the colours stores saved before colour schemes into a ColorSystem, so every
// existing store keeps its look without anything being written. Design:
// docs/superpowers/specs/2026-12-08-storefront-colour-schemes-design.md ("Existing stores").
//
// The old columns (primary_color, dark_*, ...) are frozen from the day schemes shipped:
// nothing writes them any more, and this file is their only reader.

import { generateSchemes, normalizeHex, parseColorSystem, type ColorSystem, type Palette, type Scheme } from './color-logic'

/** The hero's scheme when a section has none set: the band that used to be `primary`. */
export const HERO_DEFAULT_SCHEME = 'dark'

/** The old columns' defaults, as theme-schema.ts declared them before schemes. */
const LEGACY_DEFAULTS: Record<string, string> = {
  primary_color: '#1c2228',
  accent_color: '#c9a96e',
  background_color: '#ffffff',
  foreground_color: '#1c2228',
  muted_color: '#f4f4f5',
  dark_primary_color: '#e8e0d8',
  dark_background_color: '#0f0f10',
  dark_foreground_color: '#f0ece6',
  dark_muted_color: '#1e1e20',
  dark_accent_color: '#c9a96e',
}

function col(theme: Record<string, unknown> | null, id: string): string {
  return normalizeHex(theme?.[id]) ?? LEGACY_DEFAULTS[id]
}

function withJobs(schemes: Scheme[], id: string, jobs: Scheme['jobs']): Scheme[] {
  return schemes.map((s) => (s.id === id ? { ...s, jobs } : s))
}

/**
 * Light (and auto, which only ever followed the visitor's device): the light colours fill
 * the palette and the Light scheme is exactly the old look. Forced dark: the dark colours
 * fill it and the page, header and footer wear Ink, exactly the old dark look.
 */
export function colorSystemFromLegacy(theme: Record<string, unknown> | null, colorMode: string | null | undefined): ColorSystem {
  if (colorMode === 'dark') {
    const palette: Palette = {
      light: col(theme, 'dark_foreground_color'),
      soft: col(theme, 'dark_muted_color'),
      accent: col(theme, 'dark_accent_color'),
      dark: col(theme, 'dark_primary_color'),
      ink: col(theme, 'dark_background_color'),
    }
    let schemes = withJobs(generateSchemes(palette), 'ink', {
      background: { palette: 'ink' }, text: { palette: 'light' }, headings: { palette: 'light' },
      button: { palette: 'dark' }, buttonText: { palette: 'ink' }, accent: { palette: 'accent' },
    })
    // In dark mode the old primary was usually a light colour, and the hero band drew
    // near-white text on it. Keep the band, write on it in the page's ink.
    schemes = withJobs(schemes, HERO_DEFAULT_SCHEME, {
      background: { palette: 'dark' }, text: { palette: 'ink' }, headings: { palette: 'ink' },
      button: { palette: 'ink' }, buttonText: { palette: 'dark' }, accent: { palette: 'accent' },
    })
    return { version: 1, palette, schemes, page: 'ink', header: 'ink', footer: 'ink' }
  }

  const palette: Palette = {
    light: col(theme, 'background_color'),
    soft: col(theme, 'muted_color'),
    accent: col(theme, 'accent_color'),
    dark: col(theme, 'primary_color'),
    ink: col(theme, 'foreground_color'),
  }
  const schemes = withJobs(generateSchemes(palette), 'light', {
    background: { palette: 'light' }, text: { palette: 'ink' }, headings: { palette: 'ink' },
    button: { palette: 'dark' }, buttonText: { palette: 'light' }, accent: { palette: 'accent' },
  })
  return { version: 1, palette, schemes, page: 'light' }
}

/** The store's colours: what it saved, or its old colours converted. */
export function effectiveColorSystem(theme: Record<string, unknown> | null, colorMode: string | null | undefined): ColorSystem {
  return parseColorSystem(theme?.colors) ?? colorSystemFromLegacy(theme, colorMode)
}
