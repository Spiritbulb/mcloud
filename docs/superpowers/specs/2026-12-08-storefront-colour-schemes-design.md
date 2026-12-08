# Storefront colour schemes: design

Date: 2026-12-08. Status: ready for approval.

## Why

Merchants cannot control the parts of their store that matter most for its look. The owner tried to change the
footer colour, the button colours, and what sits behind the hero, and none of those controls exist. The controls that
do exist (six broad colours, plus six more for dark mode) change little that a merchant can see, because each colour
does several unrelated jobs. "Primary" is both the button fill and the background of a hero without an image, so a
store whose dark-mode primary is white gets a white hero (seen on Weird Candy, 2026-12-08). The storefront is about to
carry more weight (section templates and Reach are next), and colour is the base those build on.

The way forward was chosen by surveying how other builders do it (Shopify colour schemes and Horizon palettes,
Squarespace palette-generated section themes, Wix role colours, Webflow and Framer variables). They share one idea:
colours have specific jobs, and each section picks which set of colours it wears.

## Goals

- A merchant can give the header, the footer and every section its own colours, chosen from a small set of schemes.
- Each scheme states six jobs: **background, text, headings, button, button text, accent** (links, eyebrow labels,
  badges, prices).
- A merchant sets five palette colours once and gets five good schemes generated from them; changing a palette colour
  updates every scheme job linked to it.
- Picking a preset still produces a finished store in one click.
- Stores that exist today keep their current look on the day this ships.
- Every colour shown on the public store comes from the scheme in effect, including the pages that are not built from
  sections (product, cart, checkout, order, blog, login, register, account, coming-soon, not-found).

## Non-goals

- Automatic dark mode. Decided: visitors see exactly the look the merchant designed. A dark store is a store whose
  schemes are dark.
- Gradients, shadows, hover-colour controls, per-block schemes (for example one hero slide in another scheme). These can
  come later; the data shape should not rule them out.
- Fonts, corner radius and text size. They stay where they are.
- Section templates and new section types. That is the next project; this one gives it the colour model to use.
- Dropping the old colour columns from the database. They stay until a later cleanup.

## Anti-goals (a failure even if it works)

- An existing store visibly changes how it looks when this ships, without the merchant doing anything (small shifts
  in tinted backgrounds are accepted, see Existing stores).
- A merchant can end up with unreadable text without being told.
- The editor becomes a wall of colour pickers. A merchant who only picks a preset, or only edits the palette, must
  never need to open a scheme.
- A colour value reaches the page unvalidated. Colours are interpolated into CSS on a public page, so an unchecked
  value is stored XSS against every visitor (see `isValidThemeValue` in `apps/storefront/lib/theme-schema.ts`).

## Approaches considered

1. **Colour schemes generated from a palette** (chosen). Palette, then schemes with fixed jobs, then each section
   picks a scheme. It fixes all three missing controls and gives section templates a model to build on. It is the
   largest change: the editor, every section, the header, the footer, the presets and the non-section pages.
2. **More global colours.** Add header, footer, hero and button pickers to today's list. Quick, but every hero and
   footer still look the same, and it would be rebuilt once section templates arrive.
3. **Colour pickers on every section.** Most freedom, but stores drift into mismatched colours and readability is
   hard to keep.

Dark mode, considered separately: **A**, every scheme gets a dark twin and the store follows the visitor's device;
**B**, one look chosen by the merchant. The owner chose **B**. Today 46 of 51 active stores follow the visitor's device
(most with default dark colours), so visitors on dark devices will see those stores' light look after this ships.
That is accepted.

## Decisions

### The model

- **Palette:** five named colours, `light`, `soft`, `accent`, `dark`, `ink`. Each is a hex colour.
- **Scheme:** an id, a name, and the six jobs. Each job is either a link to a palette colour (`{ palette: "dark" }`) or
  its own hex colour. Editing a job to any colour unlinks only that job.
- **Five generated schemes,** in this order: Light, Soft, Accent, Dark, Ink. Default links:

  | Scheme | Background | Text | Headings | Button | Button text | Accent |
  |---|---|---|---|---|---|---|
  | Light  | light  | ink   | ink   | dark  | light | accent |
  | Soft   | soft   | ink   | ink   | ink   | light | accent |
  | Accent | accent | the more readable of light/ink | same as text | ink | light | the more readable of light/ink |
  | Dark   | dark   | light | light | accent | the more readable of light/ink | accent |
  | Ink    | ink    | light | light | light | ink   | accent |

  "The more readable of" is resolved when the palette is set and stored as a link, so the table is a starting point,
  not a live rule. The builder may adjust the defaults if testing shows a better pairing; the goal is that every
  generated scheme passes the readability check for most real palettes.
- Merchants can **add** schemes (a copy of an existing one) and rename them. The five generated ones cannot be deleted,
  because sections may point at them. A deleted custom scheme falls back to Light wherever it was used. Cap: 12 schemes.
- **Derived, never edited:** softer text, borders (normal and strong), the outline button (text colour border and
  label), button hover, card and input surfaces, and the photo overlay. These are worked out from the six jobs
  (`color-mix`), the way `--sf-border` and `--sf-foreground-subtle` already are.

### Who picks a scheme

- Every section gets a **Colour scheme** setting (a select over the store's schemes, shown as previews with sample text
  and a button, not just names).
- The **header** and the **footer** each get a scheme.
- A **page scheme** colours the page background and every page that is not built from sections. Default: Light.
- **A section with no scheme set** (my call): it uses its section type's default. The hero's default is the scheme
  converted from today's primary-coloured band; every other section follows the page scheme. "Unset" is shown in the
  editor as "Default (<scheme name>)". Presets only change sections that are unset.
- **Hero band and card** (my call): the section's scheme colours the hero band. The card that sits on the band in
  today's layouts keeps the page scheme, as it does today, so heroes do not change on ship day. Section templates (the
  next project) may give the card its own scheme setting.
- **Photo overlay** (my call): a hero with a photo gets a **"Darken photo"** setting: none, light, medium, strong. The
  overlay is black, not the scheme background, because a light background would wash the photo out instead of darkening
  it. Existing photo heroes default to "light", which equals today's 28% overlay.
- **Soft layout's alternating tint** (my call): stays a layout rule by position, but it tints with the section's own
  scheme (a derived surface, like borders), so reordering sections keeps the alternation and no extra scheme is spent.
- Product cards take their section's scheme; the card surface is derived from its background.
- Two fixed meanings stay recognisable: sale and error states use a red, and success states a green, each adjusted to
  read well on the scheme in effect. These replace the hard-coded `red-500`, `green-500`, `#4CAF50` and similar.
- The **logo** follows the header: a header scheme with a dark background uses the dark logo when the store has one.

### Layouts and presets

- Each layout (classic, classic-2, soft, studio) names its **default scheme for the header and footer**. Studio's
  inverted footer becomes "footer: Ink" instead of CSS in `store-themes.css`. Layout CSS keeps shapes, spacing and type,
  and stops choosing colours.
- A **preset** becomes a palette plus scheme assignments for the page, header and footer, plus fonts and corners, as
  today. Applying a preset does not rewrite section choices a merchant made by hand, unless the section still has its
  default scheme. Noir and other dark presets assign dark schemes to the page, header and footer, so a dark store stays
  one click away.
- The active preset is still derived by comparison, as `activePreset` does today.
- **Presets and conversion** (my call): the presets are redesigned freely for the new model. A store whose old values
  equal an old preset exactly is converted to that preset's new version, not through the generic mapping, so
  `activePreset` still recognises it and `presetForAdoption` (the layout Update button) keeps working. Stores with
  custom colours use the generic mapping. Duplicate generated schemes (for example Dark and Ink identical, as in
  Minimal) are acceptable; the merchant can retune them.

### The editor

- **Theme → Colours** shows the palette (five swatches) and the scheme list. Each scheme opens a panel with its six jobs
  (each showing its palette link or "custom") and a live preview: eyebrow, heading, body text, solid and outline
  buttons.
- **Readability check:** each scheme compares text, headings and button text with their backgrounds using the WCAG
  contrast ratio (target 4.5 : 1 for text; 3 : 1 for large headings). Below target, the editor shows a warning with a
  one-click fix (switch that job to the more readable palette colour). It never blocks saving.
- The editor preview updates live while the merchant edits, as theme values do today (`preview-listener.tsx`).
- The colour mode setting (light / dark / auto) and the twelve old colour pickers are removed from the editor and the
  Brand page.

### Existing stores

- **"Keeps its look" means close enough** (owner's decision). Text, button, accent and main background colours stay
  exactly as they are. Tinted backgrounds that are blends today (the default footer at 30% muted, `.sf-section-muted`,
  the soft layout's alternating tint, the minimal hero) stay in the same places and the same colour family, but their
  exact shade may shift slightly. `secondary_color`, which has no place in the palette, may be dropped where it only fed
  such a blend. Verify with before and after screenshots of a sample of real stores, covering every layout and the two
  forced-dark stores.

- On first read after this ships, a store with no palette gets one built from its current light colours:
  `light` = background, `soft` = muted, `accent` = accent, `dark` = primary, `ink` = foreground. Scheme assignments are
  chosen so the store looks as it does today in light mode: page, header and sections on a Light scheme whose button is
  today's primary and whose button text is today's background; the hero without an image on the scheme whose background
  is today's primary; the footer as the layout draws it today.
- Stores forced to dark (2 today) are converted from their dark colours instead, so they keep their dark look.
- Stores on `auto` or unset get their light look.
- **Old columns** (my call): frozen from ship day. They are not written by the new save path. A rollback deploy shows a
  store's look as it was at its last save before the release, which is acceptable.
- The conversion is a pure function with tests. Whether it runs once as a migration or lazily on read is the builder's
  call; either way, nothing is written to a store until the merchant saves, or the migration writes exactly what the
  function returns.

## Constraints

- **Schema changes start as a file** in `migrations/` (`YYYYMMDD_name.sql`), committed with the code (repo rule).
  New columns on `store_themes` are expected (for example `palette jsonb`, `schemes jsonb`, `assignments jsonb` for
  page/header/footer); section choices live in each section's settings in `pages.sections`.
- **Validation:** every stored colour is a hex colour; scheme ids match a short slug pattern; the number of schemes is
  capped; unknown keys are rejected. Extend the whitelist approach in `isValidThemeValue`, never interpolate anything
  else into CSS.
- **Public pages are cached** (ISR). Nothing under `app/(storefront)/store/[slug]` may read cookies, headers or search
  params. Saving colours must call `revalidateStore`.
- **Liquid templates are the home page.** Editing a `.liquid` file requires `npm run gen:manifest -w @mcloud/liquid`;
  the parity and variant tests run per layout.
- `packages/themes` imports storefront files by relative path; moving those files breaks themes (repo trap).
- Pure logic in its own `*-logic.ts` with a sibling test: scheme generation, linking and resolution, contrast,
  conversion of existing stores, and CSS variable output.
- Store settings pages rely on `settings/layout.tsx` for access; writes still go through the existing server actions,
  which check the session and store.

## How it maps onto today's code (the builder's starting point)

- All public colours already flow through `--sf-*` custom properties set on `.storefront-root`
  (`app/(storefront)/store/[slug]/layout.tsx` and `components/store/layout-wrapper.tsx`), with derived tokens in
  `storefront.css`. A scheme can be applied by setting those same properties on an element: CSS custom properties
  inherit, so a section wrapper with a scheme's values re-colours everything inside it. Every home-page section is
  already wrapped in `<div data-mcloud-section="n">` by `lib/render-page.ts`; that wrapper is where a section's scheme
  goes.
- New tokens are needed for jobs that do not exist yet: headings (today headings use `--sf-foreground`) and button text
  (today `.sf-btn-primary` uses `--sf-background`). `--sf-primary` becomes the button fill only; anything using it as a
  background (the hero without an image, the logo fallback) moves to the scheme's background.
- Hard-coded colours to move onto the scheme: listed in the 2026-12-08 audit, including `store-nav.tsx` (cart badge,
  signed-in dot), `WishlistButton.tsx`, `VerifyEmailCode.tsx`, the order page, `packages/themes/src/classic/*`
  (checkout, reviews, products, blog, services), login, register and account pages, `not-found.tsx`, and the white
  overlays and dots in each layout's `hero.liquid` and `collections-grid.liquid`.

## Left to the builder

- Exact storage shape and column names, and whether scheme CSS is emitted as one `<style>` block keyed by scheme id or
  as inline properties on each wrapper.
- The derived-colour formulas, as long as derived text stays readable.
- Whether the conversion of existing stores runs as a migration or on read.
- The editor's exact layout, within the panels shown in the mockups (scheme picker with previews, scheme panel with six
  jobs and preview, readability warning with a fix).
- How the per-layout header and footer defaults are expressed in `lib/store-themes.ts`.
- The order of work, as long as no intermediate release changes an existing store's look.
