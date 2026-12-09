// The contract between "what is configurable" and "the form the merchant sees".
// A section (or the theme) DECLARES its settings with these; the admin GENERATES
// the form from the declaration. Adding a configurable field must never require
// writing admin code.

/** A plan above Free that a section or a layout needs. */
export type PaidPlan = 'hobby' | 'pro'

/**
 * One thing in a section's list (an FAQ question, a testimonial, a logo). Every list uses
 * this one shape and each section reads only the fields it needs.
 */
export interface SectionItem {
  title?: string
  text?: string
  image?: string
  /** One of the icons the platform ships (packages/liquid classic/snippets/icon). */
  icon?: string
  buttonText?: string
  buttonUrl?: string
  /** A product id. */
  product?: string
  /** A position on the section's photo, in percent (Shop the look). */
  x?: number
  y?: number
  /** 1 to 5. */
  stars?: number
  place?: string
}

/** How the Editor edits one field of an item. */
export interface ItemField {
  key: keyof SectionItem
  label: string
  kind: 'text' | 'textarea' | 'image' | 'icon' | 'url' | 'product' | 'stars' | 'point'
  placeholder?: string
}

/** A select option. `plan`: the plan it needs; `fallback`: what visitors see below that plan (else the field's default). */
export interface SelectOption { value: string; label: string; plan?: PaidPlan; fallback?: string }

/** Show a field only while another field of the same section holds one of these values. */
export interface ShowIf { field: string; in: readonly string[] }

type Base = { id: string; label: string; showIf?: ShowIf }

export type SettingField = (
  | { id: string; type: 'text';     label: string; default?: string; placeholder?: string }
  | { id: string; type: 'textarea'; label: string; default?: string; placeholder?: string }
  | { id: string; type: 'color';    label: string; default?: string }
  | { id: string; type: 'font';     label: string; default?: string }
  | { id: string; type: 'image';    label: string }
  | { id: string; type: 'number';   label: string; default?: number; min?: number; max?: number; step?: number }
  | { id: string; type: 'select';   label: string; options: SelectOption[]; default?: string }
  | { id: string; type: 'toggle';   label: string; default?: boolean }
  /** An ordered list of product ids the merchant picks (stored as a string array). No default: empty means "let the section choose". */
  | { id: string; type: 'products'; label: string; max?: number }
  /** One of the store's colour schemes, by id. Unset means the section type's default. */
  | { id: string; type: 'scheme';   label: string }
  /** The section's own list of items (stored in the section's settings). `fields`: what the Editor shows per item. */
  | { id: string; type: 'items';    label: string; noun: string; max: number; fields: readonly ItemField[]; default?: SectionItem[] }
  /** A Nairobi date and time, stored as `YYYY-MM-DDTHH:MM` (a datetime-local input's value). */
  | { id: string; type: 'datetime'; label: string; hint?: string }
  /** An uploaded video clip (mp4 or webm). */
  | { id: string; type: 'video';    label: string }
) & Base

/** The values a schema's fields hold, keyed by field id. */
export type SettingValues = Record<string, unknown>

/** A field's default, or undefined. Used to prefill a form and to fall back on render. */
export function defaultsFor(schema: readonly SettingField[]): SettingValues {
  const out: SettingValues = {}
  for (const f of schema) {
    if ('default' in f && f.default !== undefined) out[f.id] = f.default
  }
  return out
}
