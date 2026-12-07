/**
 * A setting field schema entry (minimal type for fillDefaults).
 * The actual SettingField from @mcloud/verticals has all the ui metadata;
 * we only care about id and default for seed purposes.
 */
interface SettingFieldLike {
  id: string
  default?: unknown
}

/**
 * Fill a settings object from a schema's declared defaults. Pure (no side effects,
 * no registry dependency). Safe to call from tests.
 */
export function fillDefaults(schema: readonly SettingFieldLike[] | undefined): Record<string, unknown> {
  const settings: Record<string, unknown> = {}
  for (const f of schema ?? []) {
    if (f.default !== undefined) settings[f.id] = f.default
  }
  return settings
}

/**
 * Placeholder copy for a newly added record. Seeded (not empty) so there is
 * always a clickable target the merchant can type over. No em dashes (merchant
 * facing). Keys match what each section template reads.
 */
export const EDITABLE_LISTS_SEEDS: Record<string, Record<string, unknown>> = {
  heroSlides: { title: 'New slide', subtitle: '' },
  galleryPhotos: { image: '', caption: '' }, 
}

/**
 * A new record placeholder. Returns an empty object if the list is unknown.
 */
export function seedRecord(list: string): Record<string, unknown> {
  return { ...(EDITABLE_LISTS_SEEDS[list] ?? {}) }
}
