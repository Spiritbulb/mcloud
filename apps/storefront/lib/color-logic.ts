// Store colours: a five-colour palette, colour schemes made from it, and which scheme
// each part of the store wears. Design: docs/superpowers/specs/2026-12-08-storefront-colour-schemes-design.md
//
// A scheme gives six JOBS a colour: background, text, headings, button, button text and
// accent. Each job either links to a palette colour (so editing the palette recolours it)
// or holds its own hex. Everything else a page needs (softer text, borders, surfaces,
// hover) is derived in CSS from these six, so it stays readable whatever the merchant picks.
//
// These values are written into a <style> on every public store page. parseColorSystem is
// the only way in: it accepts 6-digit hex colours and slug ids and nothing else, so a
// stored value can never break out of the stylesheet.

export type PaletteKey = 'light' | 'soft' | 'accent' | 'dark' | 'ink'
export type Palette = Record<PaletteKey, string>
export type Job = 'background' | 'text' | 'headings' | 'button' | 'buttonText' | 'accent'
export type JobValue = { palette: PaletteKey } | { hex: string }
export type Scheme = { id: string; name: string; jobs: Record<Job, JobValue> }
export type ColorSystem = {
  version: 1
  palette: Palette
  schemes: Scheme[]
  /** The page background and every page not built from sections. */
  page: string
  /** Absent: the layout's default (lib/store-themes.ts). */
  header?: string
  footer?: string
}
export type Tone = 'light' | 'dark'

export const PALETTE_KEYS: readonly PaletteKey[] = ['light', 'soft', 'accent', 'dark', 'ink']
export const JOBS: readonly Job[] = ['background', 'text', 'headings', 'button', 'buttonText', 'accent']
export const GENERATED_IDS = ['light', 'soft', 'accent', 'dark', 'ink'] as const
export const MAX_SCHEMES = 12

const HEX6 = /^#[0-9a-f]{6}$/
const ID = /^[a-z0-9-]{1,32}$/

/** '#ABC' or '#aabbcc' -> '#aabbcc'; anything else -> null. */
export function normalizeHex(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const v = value.trim().toLowerCase()
  if (/^#[0-9a-f]{3}$/.test(v)) return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`
  return HEX6.test(v) ? v : null
}

// ── Contrast (WCAG 2.x) ─────────────────────────────────────────────────────────

function luminance(hex: string): number {
  const n = normalizeHex(hex) ?? '#000000'
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(n.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrastRatio(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

/** Dark when white text reads better on it than black text. */
export function toneOf(background: string): Tone {
  return contrastRatio('#ffffff', background) > contrastRatio('#000000', background) ? 'dark' : 'light'
}

// ── Generating and resolving ────────────────────────────────────────────────────

const link = (palette: PaletteKey): JobValue => ({ palette })

/** light or ink, whichever reads better on `on`. */
function readableOf(p: Palette, on: string): PaletteKey {
  return contrastRatio(p.light, on) >= contrastRatio(p.ink, on) ? 'light' : 'ink'
}

/** The five starting schemes. The "more readable of" choices are fixed as links now. */
export function generateSchemes(p: Palette): Scheme[] {
  const onAccent = readableOf(p, p.accent)
  return [
    { id: 'light', name: 'Light', jobs: { background: link('light'), text: link('ink'), headings: link('ink'), button: link('dark'), buttonText: link('light'), accent: link('accent') } },
    { id: 'soft', name: 'Soft', jobs: { background: link('soft'), text: link('ink'), headings: link('ink'), button: link('ink'), buttonText: link('light'), accent: link('accent') } },
    { id: 'accent', name: 'Accent', jobs: { background: link('accent'), text: link(onAccent), headings: link(onAccent), button: link('ink'), buttonText: link('light'), accent: link(onAccent) } },
    { id: 'dark', name: 'Dark', jobs: { background: link('dark'), text: link('light'), headings: link('light'), button: link('accent'), buttonText: link(onAccent), accent: link('accent') } },
    { id: 'ink', name: 'Ink', jobs: { background: link('ink'), text: link('light'), headings: link('light'), button: link('light'), buttonText: link('ink'), accent: link('accent') } },
  ]
}

export function jobColor(p: Palette, v: JobValue): string {
  return 'palette' in v ? p[v.palette] : v.hex
}

function findScheme(system: ColorSystem, id: string | null | undefined): Scheme {
  return system.schemes.find((s) => s.id === id)
    ?? system.schemes.find((s) => s.id === 'light')
    ?? system.schemes[0]
}

/** A scheme's six colours. An unknown or missing id falls back to Light. */
export function resolveScheme(system: ColorSystem, id: string | null | undefined): { id: string; colors: Record<Job, string> } {
  const s = findScheme(system, id)
  const colors = Object.fromEntries(JOBS.map((j) => [j, jobColor(system.palette, s.jobs[j])])) as Record<Job, string>
  return { id: s.id, colors }
}

// ── Readability ─────────────────────────────────────────────────────────────────

const TARGETS = { text: 4.5, headings: 3, buttonText: 4.5 } as const
type CheckedJob = keyof typeof TARGETS

function backgroundFor(job: Job): Job {
  return job === 'buttonText' ? 'button' : 'background'
}

export function readabilityIssues(colors: Record<Job, string>): { job: CheckedJob; ratio: number; target: number }[] {
  return (Object.keys(TARGETS) as CheckedJob[])
    .map((job) => ({ job, ratio: contrastRatio(colors[job], colors[backgroundFor(job)]), target: TARGETS[job] }))
    .filter((i) => i.ratio < i.target)
}

/** The palette colour that reads best for `job` in the scheme: the editor's one-click fix. */
export function readableFix(system: ColorSystem, schemeId: string, job: Job): JobValue {
  const on = resolveScheme(system, schemeId).colors[backgroundFor(job)]
  const best = [...PALETTE_KEYS].sort((a, b) => contrastRatio(system.palette[b], on) - contrastRatio(system.palette[a], on))[0]
  return link(best)
}

// ── Validation ──────────────────────────────────────────────────────────────────

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const onlyKeys = (o: Record<string, unknown>, allowed: readonly string[]) => Object.keys(o).every((k) => allowed.includes(k))

function parseJob(v: unknown): JobValue | null {
  if (!isObject(v)) return null
  if (onlyKeys(v, ['palette']) && typeof v.palette === 'string' && (PALETTE_KEYS as readonly string[]).includes(v.palette)) {
    return { palette: v.palette as PaletteKey }
  }
  if (onlyKeys(v, ['hex'])) {
    const hex = normalizeHex(v.hex)
    return hex ? { hex } : null
  }
  return null
}

function parseScheme(v: unknown): Scheme | null {
  if (!isObject(v) || !onlyKeys(v, ['id', 'name', 'jobs'])) return null
  if (typeof v.id !== 'string' || !ID.test(v.id)) return null
  if (typeof v.name !== 'string' || v.name.trim().length < 1 || v.name.length > 40) return null
  if (!isObject(v.jobs) || !onlyKeys(v.jobs, JOBS)) return null
  const jobs = {} as Record<Job, JobValue>
  for (const j of JOBS) {
    const parsed = parseJob(v.jobs[j])
    if (!parsed) return null
    jobs[j] = parsed
  }
  return { id: v.id, name: v.name, jobs }
}

/** The only door in: a fully valid system, or null. */
export function parseColorSystem(raw: unknown): ColorSystem | null {
  if (!isObject(raw) || !onlyKeys(raw, ['version', 'palette', 'schemes', 'page', 'header', 'footer'])) return null
  if (raw.version !== 1) return null
  if (!isObject(raw.palette) || !onlyKeys(raw.palette, PALETTE_KEYS)) return null
  const palette = {} as Palette
  for (const k of PALETTE_KEYS) {
    const hex = normalizeHex(raw.palette[k])
    if (!hex) return null
    palette[k] = hex
  }
  if (!Array.isArray(raw.schemes) || raw.schemes.length < 1 || raw.schemes.length > MAX_SCHEMES) return null
  const schemes: Scheme[] = []
  for (const s of raw.schemes) {
    const parsed = parseScheme(s)
    if (!parsed || schemes.some((x) => x.id === parsed.id)) return null
    schemes.push(parsed)
  }
  // A reference to a scheme that is not there falls back for that part alone (page to Light,
  // header and footer to their layout default), so one bad id never discards the colours.
  const known = (id: unknown) => typeof id === 'string' && schemes.some((s) => s.id === id)
  const page = known(raw.page) ? (raw.page as string) : known('light') ? 'light' : schemes[0].id
  const system: ColorSystem = { version: 1, palette, schemes, page }
  for (const part of ['header', 'footer'] as const) {
    if (known(raw[part])) system[part] = raw[part] as string
  }
  return system
}

/**
 * Whether two values are the same valid colour system. Both go through parseColorSystem,
 * which rebuilds every object in a fixed key order, so a jsonb round trip (which reorders
 * keys) still compares equal. Scheme order counts: it is the order the editor lists them.
 */
export function sameColorSystem(a: unknown, b: unknown): boolean {
  const pa = parseColorSystem(a)
  const pb = parseColorSystem(b)
  return !!pa && !!pb && JSON.stringify(pa) === JSON.stringify(pb)
}

// ── Editor preview ─────────────────────────────────────────────────────────────
// The preview page is rendered from the SAVED colours; the Editor posts unsaved colours to
// it live (preview-listener). Two things change what the server must render, so they travel
// in the preview URL instead: the page scheme (unset sections follow it) and scheme ids the
// saved system lacks (a section that wears a new scheme must keep that id).

export type DraftSchemes = { page: string; ids: string[]; removed?: string[] }

/** What the preview URL must carry for `draft`, or null when it renders the same as `saved`. */
export function draftSchemesParam(saved: ColorSystem, draft: ColorSystem): DraftSchemes | null {
  const known = new Set(saved.schemes.map((s) => s.id))
  const kept = new Set(draft.schemes.map((s) => s.id))
  const ids = draft.schemes.map((s) => s.id).filter((id) => !known.has(id))
  // A deleted scheme must reload too: sections that wore it fall back to their default.
  const removed = saved.schemes.map((s) => s.id).filter((id) => !kept.has(id))
  if (ids.length === 0 && removed.length === 0 && draft.page === saved.page) return null
  return removed.length ? { page: draft.page, ids, removed } : { page: draft.page, ids }
}

/**
 * `saved`, with the draft's deleted custom schemes removed, its new ids added (as copies of
 * Light) and its page scheme. Built-in schemes are never removed. Anything invalid is ignored.
 */
export function withDraftSchemes(saved: ColorSystem, raw: unknown): ColorSystem {
  if (!isObject(raw)) return saved
  const builtIn: readonly string[] = GENERATED_IDS
  const removed = Array.isArray(raw.removed) ? raw.removed : []
  const schemes = saved.schemes.filter((s) => builtIn.includes(s.id) || !removed.includes(s.id))
  const ids = Array.isArray(raw.ids) ? raw.ids : []
  for (const id of ids) {
    if (schemes.length >= MAX_SCHEMES) break
    if (typeof id !== 'string' || !ID.test(id) || schemes.some((s) => s.id === id)) continue
    schemes.push({ id, name: id, jobs: { ...schemes[0].jobs } })
  }
  const known = (id: unknown) => typeof id === 'string' && schemes.some((s) => s.id === id)
  const next: ColorSystem = { ...saved, schemes, page: known(raw.page) ? (raw.page as string) : known(saved.page) ? saved.page : 'light' }
  if (!known(next.header)) delete next.header
  if (!known(next.footer)) delete next.footer
  return next
}

// ── Output ──────────────────────────────────────────────────────────────────────

const CSS_VARS: Record<Job, string> = {
  background: '--sf-background',
  text: '--sf-foreground',
  headings: '--sf-heading',
  button: '--sf-primary',
  buttonText: '--sf-on-primary',
  accent: '--sf-accent',
}

/**
 * One rule per scheme, setting its six base variables wherever it is worn. storefront.css
 * re-derives every other token on [data-sf-scheme], so nested schemes stay consistent.
 * Ids and colours are re-checked here, so even a hand-built system cannot inject.
 */
export function schemeCss(system: ColorSystem): string {
  return system.schemes
    .filter((s) => ID.test(s.id))
    .map((s) => {
      const { colors } = resolveScheme(system, s.id)
      const decls = JOBS.map((j) => {
        const hex = normalizeHex(colors[j])
        return hex ? `${CSS_VARS[j]}:${hex};` : ''
      }).join('')
      return `[data-sf-scheme="${s.id}"]{${decls}}`
    })
    .join('')
}

/** The attributes an element wears a scheme with. */
export function schemeAttrs(system: ColorSystem, id: string | null | undefined): { 'data-sf-scheme': string; 'data-sf-tone': Tone } {
  const s = resolveScheme(system, id)
  return { 'data-sf-scheme': s.id, 'data-sf-tone': toneOf(s.colors.background) }
}
