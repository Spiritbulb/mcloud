// lib/render-page.ts
// Renders a data-page: loop its ordered section list, render each repo Liquid
// section with the context slice it needs, concatenate inside the shared
// min-h-screen wrapper. Unknown section types are skipped (logged), never throw.
import { hasTemplate, renderTemplate } from '@mcloud/liquid'
import { resolveThemeId, templateKeyFor } from './store-themes'
import { SECTION_REGISTRY, defaultSchemeFor, type PageSection, type PageRenderContext, type SectionType } from './sections'
import { schemeAttrs } from './color-logic'
import { colorSystemFromLegacy } from './color-legacy-logic'

export async function renderPage(sections: PageSection[], ctx: PageRenderContext): Promise<string> {
  // The store's theme picks the template folder. The Editor preview passes a store
  // whose settings carry the UNSAVED themeId, so switching themes previews for free.
  const theme = resolveThemeId((ctx.store as { settings?: unknown } | null)?.settings)
  const fellBack: string[] = []
  // Colours: each section wears its own scheme, else its type's default. A caller with no
  // colours gets the default look. The ids come from the store's parsed system and fall
  // back to Light, so a stored setting can never reach the markup as written.
  const colors = ctx.colors ?? colorSystemFromLegacy(null, undefined)
  const page = schemeAttrs(colors, colors.page)
  let body = ''
  // The INDEX is the section's identity, because that is what the Editor's rail
  // uses to address it (sections[i]). It must count every section in the stored
  // list, including any that get skipped below, or an unknown type would shift
  // every later section's id and the rail would edit the wrong one.
  let index = -1
  for (const s of sections) {
    index++
    // Switched off in the Editor: nothing renders, but the index is consumed above.
    if (s.settings?.hidden === true) continue
    const def = SECTION_REGISTRY[s.type as SectionType]
    if (!def) {
      console.warn(`[storefront] unknown section type skipped: ${s.type}`)
      continue
    }
    const key = templateKeyFor(theme, def.file, hasTemplate)
    if (theme !== 'classic' && key.startsWith('classic/')) fellBack.push(def.file)
    const html = await renderTemplate(key, {
      ...def.pickContext(ctx, s.settings),
      // `settings` is kept as-is: five templates reassign it to store.settings and
      // rely on that. The section's OWN config therefore needs an unambiguous name,
      // or it is silently shadowed in exactly those five.
      settings: s.settings ?? {},
      section: s.settings ?? {},
      // For parts of a section that sit on the page rather than the section (the hero card).
      page_scheme: page['data-sf-scheme'],
      page_tone: page['data-sf-tone'],
    })
    // A section with nothing to show (no collections, no services yet) renders nothing for a
    // visitor. In the Editor it would be listed yet invisible, so the preview says why.
    const shown = html.trim() === '' && ctx.placeholders ? emptyPlaceholder(s.type, def.label) : html
    // Anchor every section in the DOM so the Editor can scroll to it, outline it,
    // and report clicks on it. Inert for a real visitor: nothing styles or scripts
    // this attribute outside the preview.
    const chosen = typeof s.settings?.color_scheme === 'string' ? s.settings.color_scheme : undefined
    const known = chosen !== undefined && colors.schemes.some((x) => x.id === chosen)
    const wear = schemeAttrs(colors, known ? chosen : defaultSchemeFor(s.type, colors, s.settings))
    body += `<div data-mcloud-section="${index}" data-sf-scheme="${wear['data-sf-scheme']}" data-sf-tone="${wear['data-sf-tone']}">${shown}</div>`
  }
  if (fellBack.length) {
    console.warn(`[storefront] theme ${theme} has no ${[...new Set(fellBack)].join(', ')}; used classic`)
  }
  return `<div class="min-h-screen">${body}</div>`
}

const EMPTY_HINTS: Record<string, string> = {
  collections: 'No collections to show yet. It appears here once your store has collections.',
  services: 'No services yet. Add one under Services and it appears here.',
  featured: 'No products to show yet. Add products and they appear here.',
  'all-products': 'No products to show yet. Add products and they appear here.',
}

/** The Editor-only note for a section with nothing to show. Our own strings only: nothing from the request or the store. */
function emptyPlaceholder(type: string, label: string): string {
  const hint = EMPTY_HINTS[type] ?? 'Nothing to show here yet.'
  return `<div data-sf-placeholder class="sf-placeholder"><p class="sf-placeholder__title">${escapeHtml(label)}</p>`
    + `<p>${escapeHtml(hint)}</p><p class="sf-placeholder__note">Only you see this, in the Editor.</p></div>`
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
