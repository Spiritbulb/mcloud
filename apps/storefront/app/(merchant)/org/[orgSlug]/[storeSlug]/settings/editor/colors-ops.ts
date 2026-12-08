// Edits to a store's colour system (lib/color-logic.ts), as the Editor's Colours panel
// makes them. Pure: each takes a system and returns a new one, or the SAME object when
// the edit is refused (invalid colour, unknown scheme, a limit), so the reducer can tell
// that nothing happened.

import {
  GENERATED_IDS, MAX_SCHEMES, normalizeHex,
  type ColorSystem, type Job, type JobValue, type PaletteKey,
} from '@/lib/color-logic'

const GENERATED: readonly string[] = GENERATED_IDS
export type Part = 'page' | 'header' | 'footer'

export function isGenerated(id: string): boolean {
  return GENERATED.includes(id)
}

export function setPalette(system: ColorSystem, key: PaletteKey, value: string): ColorSystem {
  const hex = normalizeHex(value)
  if (!hex || system.palette[key] === hex) return system
  return { ...system, palette: { ...system.palette, [key]: hex } }
}

export function setJob(system: ColorSystem, schemeId: string, job: Job, value: JobValue): ColorSystem {
  const i = system.schemes.findIndex((s) => s.id === schemeId)
  if (i < 0) return system
  let next: JobValue
  if ('palette' in value) next = { palette: value.palette }
  else {
    const hex = normalizeHex(value.hex)
    if (!hex) return system
    next = { hex }
  }
  const schemes = [...system.schemes]
  schemes[i] = { ...schemes[i], jobs: { ...schemes[i].jobs, [job]: next } }
  return { ...system, schemes }
}

/** A copy of `fromId` (or Light) as a new custom scheme, at the end of the list. */
export function addScheme(system: ColorSystem, fromId: string): ColorSystem {
  if (system.schemes.length >= MAX_SCHEMES) return system
  const from = system.schemes.find((s) => s.id === fromId) ?? system.schemes[0]
  const taken = new Set(system.schemes.map((s) => s.id))
  let n = 1
  while (taken.has(`scheme-${n}`)) n++
  const custom = system.schemes.filter((s) => !isGenerated(s.id)).length
  return {
    ...system,
    schemes: [...system.schemes, { id: `scheme-${n}`, name: `Scheme ${custom + 1}`, jobs: { ...from.jobs } }],
  }
}

export function renameScheme(system: ColorSystem, schemeId: string, name: string): ColorSystem {
  const clean = name.trim()
  if (clean.length < 1 || clean.length > 40) return system
  const i = system.schemes.findIndex((s) => s.id === schemeId)
  if (i < 0 || system.schemes[i].name === clean) return system
  const schemes = [...system.schemes]
  schemes[i] = { ...schemes[i], name: clean }
  return { ...system, schemes }
}

/**
 * Remove a custom scheme. The five generated ones always stay. Whatever wore it falls
 * back: the page to Light, the header and footer to their layout's default. Sections
 * that named it fall back when they render (render-page.ts), so they need no edit here.
 */
export function deleteScheme(system: ColorSystem, schemeId: string): ColorSystem {
  if (isGenerated(schemeId) || !system.schemes.some((s) => s.id === schemeId)) return system
  const next: ColorSystem = { ...system, schemes: system.schemes.filter((s) => s.id !== schemeId) }
  if (next.page === schemeId) next.page = 'light'
  if (next.header === schemeId) delete next.header
  if (next.footer === schemeId) delete next.footer
  return next
}

/** Point the page, header or footer at a scheme. `null` returns the header/footer to the layout's default. */
export function setPart(system: ColorSystem, part: Part, schemeId: string | null): ColorSystem {
  if (schemeId === null) {
    if (part === 'page' || system[part] === undefined) return system
    const next = { ...system }
    delete next[part]
    return next
  }
  if (!system.schemes.some((s) => s.id === schemeId) || system[part] === schemeId) return system
  return { ...system, [part]: schemeId }
}
