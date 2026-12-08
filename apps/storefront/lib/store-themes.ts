// Store themes: which LAYOUT a store's home page, nav and footer use.
//
// A theme is a folder of Liquid sections (packages/liquid/themes/<id>/sections).
// It is separate from a preset (lib/theme-presets.ts), which only sets colours and
// fonts. The store's choice lives in stores.settings.themeId; anything missing or
// unknown is Classic, so a store that never chose renders exactly as it always has.
//
// Pure and client-safe: the Editor and the dashboard import this, so it must not
// import @mcloud/liquid (that would ship every template to the browser). Callers
// that resolve templates pass `has` in.

import { THEME_PRESETS, activePreset } from './theme-presets'
import { resolveScheme, type ColorSystem } from './color-logic'

export type StoreThemeId = 'classic' | 'classic-2' | 'studio' | 'soft'

export interface StoreThemeDef {
  id: StoreThemeId
  name: string
  /** One line in the Editor's layout picker. */
  description: string
  /** Preset applied on Update when the store still has the untouched Classic look. */
  defaultPreset: string
  /** Presets that suit this layout, named under the picker. */
  suggestedPresets: string[]
  /** Offered to merchants. A theme is released once all its templates exist. */
  released: boolean
  /** The schemes the header and footer wear until the merchant picks their own. */
  colorDefaults: { header: string; footer: string }
}

export const STORE_THEMES: readonly StoreThemeDef[] = [
  {
    id: 'classic-2',
    name: 'Classic 2',
    description: 'The editorial look, refreshed: more space, larger images, cleaner cards.',
    defaultPreset: 'classic',
    suggestedPresets: ['classic', 'craft', 'minimal'],
    released: true,
    colorDefaults: { header: 'light', footer: 'light' },
  },
  {
    id: 'studio',
    name: 'Studio',
    description: 'Bold and image-led: big headlines, edge-to-edge grids, a dark footer.',
    defaultPreset: 'bold',
    suggestedPresets: ['bold', 'noir', 'tech', 'minimal'],
    released: true,
    colorDefaults: { header: 'light', footer: 'ink' },
  },
  {
    id: 'soft',
    name: 'Soft',
    description: 'Rounded and airy: pill buttons, soft shadows, warm section colours.',
    defaultPreset: 'market',
    suggestedPresets: ['market', 'craft', 'giving'],
    released: true,
    colorDefaults: { header: 'light', footer: 'light' },
  },
  {
    id: 'classic',
    name: 'Classic (original)',
    description: 'The design your store has always had.',
    defaultPreset: 'classic',
    suggestedPresets: ['classic', 'craft', 'minimal'],
    released: true,
    colorDefaults: { header: 'light', footer: 'light' },
  },
]

/** The theme the dashboard's Update button moves a store to. */
export const UPGRADE_TARGET: StoreThemeId = 'classic-2'

export function isStoreThemeId(v: unknown): v is StoreThemeId {
  return STORE_THEMES.some((t) => t.id === v)
}

/** The store's theme from its settings object. Missing, malformed or unknown is Classic. */
export function resolveThemeId(settings: unknown): StoreThemeId {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return 'classic'
  const id = (settings as Record<string, unknown>).themeId
  return isStoreThemeId(id) ? id : 'classic'
}

export function themeDef(id: StoreThemeId): StoreThemeDef {
  return STORE_THEMES.find((t) => t.id === id)!
}

/** The header's and footer's schemes: the store's choice, else the layout's default. Unknown ids are Light. */
export function headerFooterSchemes(system: ColorSystem, themeId: StoreThemeId): { header: string; footer: string } {
  const d = themeDef(themeId).colorDefaults
  return {
    header: resolveScheme(system, system.header ?? d.header).id,
    footer: resolveScheme(system, system.footer ?? d.footer).id,
  }
}

/** `<theme>/sections/<file>` if that template exists, else Classic's. */
export function templateKeyFor(themeId: StoreThemeId, file: string, has: (key: string) => boolean): string {
  const own = `${themeId}/sections/${file}`
  return themeId !== 'classic' && has(own) ? own : `classic/sections/${file}`
}

/**
 * The look to apply when a store adopts `target`, or null to keep its own. Only a store
 * still on the untouched Classic look (including no theme row at all) takes the theme's
 * default preset; anyone who chose fonts or colours keeps them. `colorMode` is the store's
 * old settings.colorMode, which decides how unsaved colours convert.
 */
export function presetForAdoption(
  currentTheme: Record<string, unknown>,
  target: StoreThemeId,
  colorMode?: string | null,
): { values: Record<string, string>; colors: ColorSystem } | null {
  if (activePreset(currentTheme, undefined, colorMode)?.id !== 'classic') return null
  const preset = THEME_PRESETS.find((p) => p.id === themeDef(target).defaultPreset)
  return preset ? { values: { ...preset.values }, colors: preset.colors } : null
}

/**
 * What adopting `target` writes: always `settings.themeId` (and nothing else in
 * settings), plus the theme's default fonts and colours only when presetForAdoption says
 * the store has not chosen its own.
 */
export function adoptionWrites(
  currentTheme: Record<string, unknown>,
  target: StoreThemeId,
  colorMode?: string | null,
): { settingsPatch: { themeId: StoreThemeId }; themeValues: Record<string, string> | null; colors: ColorSystem | null } {
  const preset = presetForAdoption(currentTheme, target, colorMode)
  return { settingsPatch: { themeId: target }, themeValues: preset?.values ?? null, colors: preset?.colors ?? null }
}

/**
 * The store's theme row as adoptTheme should see it: `{}` when the store has none,
 * null when the read FAILED. A failed read must stop the update, or it would look
 * like the untouched Classic look and the merchant's own colours would be replaced.
 */
export function themeRowForAdoption(result: { data: unknown; error: unknown }): Record<string, unknown> | null {
  if (result.error) return null
  return result.data && typeof result.data === 'object' ? (result.data as Record<string, unknown>) : {}
}
