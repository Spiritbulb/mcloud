// lib/render-page.ts
// Renders a data-page: loop its ordered section list, render each repo Liquid
// section with the context slice it needs, concatenate inside the shared
// min-h-screen wrapper. Unknown section types are skipped (logged), never throw.
import { hasTemplate, renderTemplate } from '@mcloud/liquid'
import { resolveThemeId, templateKeyFor } from './store-themes'
import { SECTION_REGISTRY, defaultSchemeFor, type PageSection, type PageRenderContext, type SectionType } from './sections'
import { schemeAttrs } from './color-logic'
import { colorSystemFromLegacy } from './color-legacy-logic'
import { forVisitors, planNote } from './section-plans'

export async function renderPage(sections: PageSection[], input: PageRenderContext): Promise<string> {
  // Templates build in-store links from store.base_path, never from the slug, so a store on its own
  // domain links to /tic-tac instead of /store/<slug>/tic-tac (and a redirect).
  const store = (input.store ?? {}) as { slug?: string }
  const ctx: PageRenderContext = { ...input, store: { ...store, base_path: input.linkBase ?? `/store/${store.slug ?? ''}` } }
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
  const plan = ctx.plan ?? 'free'
  for (const raw of sections) {
    index++
    // Switched off in the Editor: nothing renders, but the index is consumed above.
    if (raw.settings?.hidden === true) continue
    const def = SECTION_REGISTRY[raw.type as SectionType]
    if (!def) {
      console.warn(`[storefront] unknown section type skipped: ${raw.type}`)
      continue
    }
    // Paid things above the store's plan: the Editor draws them in full with a note (try before
    // you buy); visitors get the free form, or nothing for a paid section (lib/section-plans.ts).
    const note = ctx.placeholders ? planNote(raw, plan, SECTION_REGISTRY) : null
    const s = ctx.placeholders ? raw : forVisitors(raw, plan, SECTION_REGISTRY)
    if (!s) continue
    const key = templateKeyFor(theme, def.file, hasTemplate)
    if (theme !== 'classic' && key.startsWith('classic/') && !def.shared) fellBack.push(def.file)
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
    const noteHtml = note ? `<p data-sf-plan-note class="sf-plan-note">${escapeHtml(note)}</p>` : ''
    body += `<div data-mcloud-section="${index}" data-sf-scheme="${wear['data-sf-scheme']}" data-sf-tone="${wear['data-sf-tone']}">${noteHtml}${shown}</div>`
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
  story: 'Add a heading, some text or a photo and it appears here.',
  columns: 'Add a column and it appears here.',
  faq: 'Add a question and it appears here.',
  testimonials: 'Chat screenshots show reviews that have one. Add a review with a screenshot in Store → Reviews.',
  contact: 'Add a heading, or your WhatsApp number under Socials, and it appears here.',
  location: 'Add your address and the map appears here.',
  logos: 'Add a logo and it appears here.',
  video: 'Paste a YouTube or TikTok link and the video appears here. Short vm.tiktok.com links do not work; open the video and copy its full link.',
  promo: 'Add a heading and it appears here. A promo whose end time has passed is hidden.',
  'shop-look': 'Add the photo and at least one product and it appears here.',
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
