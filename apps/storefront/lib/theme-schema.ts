// The theme's settings, declared once. The Editor GENERATES its form from this,
// and updateStoreTheme whitelists against it, so the form, the validator and the
// store_themes table cannot drift apart.
//
// Each field id IS the store_themes column name.

import type { SettingField } from '@mcloud/verticals'

/**
 * The colour columns stores saved before colour schemes. Frozen: nothing writes them, the
 * Editor does not show them, and lib/color-legacy-logic.ts is their only reader. Colours
 * now live in store_themes.colors (lib/color-logic.ts).
 */
export const LEGACY_COLOR_COLUMNS: readonly string[] = [
  'primary_color', 'secondary_color', 'accent_color', 'background_color', 'foreground_color', 'muted_color',
  'dark_primary_color', 'dark_background_color', 'dark_foreground_color', 'dark_muted_color',
  'dark_accent_color', 'dark_secondary_color',
]

export const THEME_SCHEMA: readonly SettingField[] = [
  { id: 'heading_font',            type: 'font',   label: 'Heading font',      default: 'Playfair Display' },
  { id: 'body_font',               type: 'font',   label: 'Body font',         default: 'Inter' },
  { id: 'border_radius',           type: 'select', label: 'Corners',           default: '0px',
    options: [
      { value: '0px',  label: 'Square' },
      { value: '4px',  label: 'Slightly rounded' },
      { value: '8px',  label: 'Rounded' },
      { value: '16px', label: 'Very rounded' },
    ] },
  // Applied as --sf-font-scale (the layout scales <html> font-size by it).
  { id: 'font_scale',              type: 'number', label: 'Text size', default: 1, min: 0.8, max: 1.4, step: 0.05 },
]

/** The store_themes columns the Editor may write. Derived, never hand-maintained. */
export const THEME_COLUMNS: readonly string[] = THEME_SCHEMA.map((f) => f.id)

const HEX = /^#[0-9a-fA-F]{3,8}$/
const FONT = /^[A-Za-z0-9 ]{1,60}$/
const LENGTH = /^\d{1,3}(px|rem|em|%)?$/
const SCALE = /^\d(\.\d+)?$/

/**
 * Is `value` acceptable for the field `id`? These values are interpolated into
 * CSS custom properties on the storefront, so an unvalidated string is stored XSS
 * against every visitor to that store. Unknown ids are rejected outright.
 *
 * A `select` accepts its own options, or any plain CSS length. The options are
 * what the Editor OFFERS; they are not the only values the column has ever held.
 * The old appearance page shipped a "Pill" radius of 999px, and a store row can
 * hold a bare `0`, so a strict option-set check would reject a value the merchant
 * already has and lock them out of saving. LENGTH is itself a strict whitelist
 * (digits plus an optional unit), so nothing is loosened: `calc(100% - 2px)`,
 * `url(...)` and every injection payload are still rejected.
 */
export function isValidThemeValue(id: string, value: string): boolean {
  const field = THEME_SCHEMA.find((f) => f.id === id)
  if (!field) return false

  switch (field.type) {
    case 'color':  return HEX.test(value)
    case 'font':   return FONT.test(value)
    case 'number': return SCALE.test(value)
    case 'select': return field.options.some((o) => o.value === value) || LENGTH.test(value)
    default:       return LENGTH.test(value)
  }
}
