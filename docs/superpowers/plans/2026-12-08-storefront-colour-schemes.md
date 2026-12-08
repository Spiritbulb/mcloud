# Storefront Colour Schemes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the store's twelve global colours and automatic dark mode with a five-colour palette, generated colour schemes with six jobs each, and a scheme choice on every section, the header, the footer and the page.

**Architecture:** All public colours already flow through `--sf-*` custom properties. A scheme is applied by tagging an element `data-sf-scheme="<id>" data-sf-tone="light|dark"`; a server-generated `<style>` block sets that scheme's six base variables on the tag, and one rule in `storefront.css` re-derives every other token there, so everything inside follows. Pure logic (generation, links, contrast, validation, CSS, legacy conversion) lives in `*-logic.ts` files with tests; components and templates only read ids and attributes.

**Tech Stack:** Next 16 App Router, React 19, TypeScript 6, Liquid (`packages/liquid`), Supabase (service role, server actions), `node:test` + `assert`.

**Spec:** `docs/superpowers/specs/2026-12-08-storefront-colour-schemes-design.md`

## Global Constraints

- Six jobs per scheme, exactly: `background`, `text`, `headings`, `button`, `buttonText`, `accent`.
- Palette keys, exactly: `light`, `soft`, `accent`, `dark`, `ink`. Generated scheme ids, in order: `light`, `soft`, `accent`, `dark`, `ink`.
- At most 12 schemes. Generated schemes cannot be deleted. A scheme id matches `^[a-z0-9-]{1,32}$`.
- Every stored colour matches `^#[0-9a-fA-F]{6}$` (normalise 3-digit input to 6). Nothing else is ever interpolated into CSS.
- Contrast targets: 4.5 : 1 for text and button text, 3 : 1 for headings. Warn, never block.
- No automatic dark mode: remove `data-sf-mode`, the dark token blocks and the colour mode setting from the store and editor. Old columns (`*_color`, `dark_*`) stay in the table, frozen, read only by the legacy conversion.
- Existing stores look "close enough" to today: text, buttons, accents and main backgrounds exact; tinted blends may shift slightly.
- Repo rules: schema change starts as a file in `migrations/`; public store pages must not read cookies/headers/searchParams; saving calls `revalidateStore(slug)`; after editing any `.liquid`, run `npm run gen:manifest -w @mcloud/liquid`; pure logic in `*-logic.ts` with a sibling `.test.ts`; match each file's indentation and quote style; commits `type(scope): summary` with no co-author lines.
- Low-RAM machine: run `npx turbo run typecheck lint test --concurrency=1` with no dev server up.

## Review Focus

1. A store with no `colors` value at all (46 stores today): it must render from the legacy conversion, identical to the light look it has now. Test: Task 2 `legacy classic defaults`.
2. A section, header or footer pointing at a scheme id that no longer exists (deleted custom scheme, hand-edited JSON): must fall back to `light`, never render unstyled. Test: Task 1 `resolve unknown id falls back to light`.
3. Hostile values in `colors` (CSS injection like `#fff;}body{`, 1000 schemes, unknown keys, non-object): rejected on save and ignored on render. Test: Task 1 `parse rejects` cases.
4. A forced-dark store (Weird Candy and one other): stays dark after the switch, including header and footer, and its nav line is not a white bar. Test: Task 2 `legacy forced dark`; Task 4 tone rule test.
5. A palette where two colours are equal (Minimal: accent = primary = foreground): generation still produces five valid schemes and readable defaults where possible. Test: Task 1 `generate with duplicate palette colours`.

---

### Task 0: Baseline screenshots and branch

**Files:**
- Create: `docs/test-runs/2026-12-08-colour-schemes/README.md` (list of stores and shots), shots under `docs/test-runs/2026-12-08-colour-schemes/before/`

- [ ] **Step 1:** Commit the pending dark-mode nav fix on `staging` (`store-themes.css` and `lib/store-themes-css.test.ts` only; leave `apps/storefront/next.config.ts` uncommitted): `fix(storefront): the studio nav line no longer shows as a white bar in dark mode`.
- [ ] **Step 2:** `git switch -c feat/colour-schemes` from `staging`.
- [ ] **Step 3:** Pick a sample of active stores: one per layout (`classic`, `classic-2`, `soft`, `studio`, unset), both forced-dark stores, and two with a `store_themes` row whose colours match no preset. Query with the read-only DB helper pattern used earlier (a temp script under `scripts/`, deleted afterwards).
- [ ] **Step 4:** Start the storefront dev server on 3001 and screenshot each store's home, one product page and `/account/login` at 1280×900 (full page) and 390×844 into `before/`, using a light browser colour scheme. Stop the server.
- [ ] **Step 5:** Commit the README and shots: `docs(storefront): baseline screenshots before colour schemes`.

### Task 1: Colour scheme logic

**Files:**
- Create: `apps/storefront/lib/color-logic.ts`
- Test: `apps/storefront/lib/color-logic.test.ts`

**Interfaces:**
- Produces:
  - `type PaletteKey = 'light' | 'soft' | 'accent' | 'dark' | 'ink'`; `type Palette = Record<PaletteKey, string>`
  - `type Job = 'background' | 'text' | 'headings' | 'button' | 'buttonText' | 'accent'`; `const JOBS: readonly Job[]`
  - `type JobValue = { palette: PaletteKey } | { hex: string }`
  - `type Scheme = { id: string; name: string; jobs: Record<Job, JobValue> }`
  - `type ColorSystem = { version: 1; palette: Palette; schemes: Scheme[]; page: string; header?: string; footer?: string }` (`header`/`footer` absent means "the layout's default")
  - `const GENERATED_IDS = ['light', 'soft', 'accent', 'dark', 'ink'] as const`; `const MAX_SCHEMES = 12`
  - `generateSchemes(palette: Palette): Scheme[]`: the spec table; "more readable of light/ink" resolved by `contrastRatio` and stored as a link.
  - `resolveScheme(system: ColorSystem, id: string | null | undefined): { id: string; colors: Record<Job, string> }`: unknown or missing id falls back to `light` (then the first scheme).
  - `contrastRatio(a: string, b: string): number` (WCAG 2.x relative luminance); `toneOf(bg: string): 'light' | 'dark'` (dark when white text has the higher contrast on `bg`).
  - `readabilityIssues(colors: Record<Job, string>): { job: 'text' | 'headings' | 'buttonText'; ratio: number; target: number }[]`
  - `readableFix(system: ColorSystem, schemeId: string, job: Job): JobValue`: the palette colour with the best contrast against that job's background (`background` for text/headings, `button` for buttonText).
  - `parseColorSystem(raw: unknown): ColorSystem | null`: strict: version 1, exact palette keys, 1 to 12 schemes, ids unique and slug-shaped, names 1 to 40 chars, every job present and either a known palette key or a 6-digit hex, `page`/`header`/`footer` ids that exist; unknown keys rejected; 3-digit hex normalised.
  - `schemeCss(system: ColorSystem): string`: one rule per scheme, `[data-sf-scheme="<id>"]{--sf-background:…;--sf-foreground:…;--sf-heading:…;--sf-primary:…;--sf-on-primary:…;--sf-accent:…}`; ids and colours come only from a parsed system.
  - `schemeAttrs(system: ColorSystem, id: string | null | undefined): { 'data-sf-scheme': string; 'data-sf-tone': 'light' | 'dark' }`

- [ ] **Step 1: Write the failing tests** in `color-logic.test.ts`:
  - `generate`: for palette `{ light:'#fff8f0', soft:'#f6e3ef', accent:'#ff4f8b', dark:'#3b1f4a', ink:'#16101c' }`, `generateSchemes` returns ids `['light','soft','accent','dark','ink']`; `light.jobs.background` is `{palette:'light'}`, `light.jobs.button` is `{palette:'dark'}`; `dark.jobs.text` is `{palette:'light'}`; `ink.jobs.buttonText` is `{palette:'ink'}`.
  - `generate with duplicate palette colours`: palette where `accent === dark === ink === '#000000'` and `light === '#ffffff'` still yields five schemes and `accent.jobs.text` resolves to `#ffffff`.
  - `contrast`: `contrastRatio('#000000','#ffffff')` rounds to `21`; `contrastRatio('#777777','#ffffff')` is between 4.4 and 4.5; `toneOf('#0a0a0a') === 'dark'`, `toneOf('#fff8f0') === 'light'`.
  - `resolve unknown id falls back to light`: `resolveScheme(sys, 'gone').id === 'light'`, and `resolveScheme(sys, undefined).id === 'light'`.
  - `readability`: a scheme with background `#ff4f8b` and text `#ffd1e1` reports `{ job: 'text', target: 4.5 }`; `readableFix` for that job returns `{palette:'ink'}`.
  - `parse rejects`: `null`, `'x'`, a system with `palette.light = '#fff;}body{color:red'`, 13 schemes, duplicate ids, id `'Bad Id'`, a job `{ palette: 'teal' }`, `page: 'missing'`, an extra top-level key `evil`; each returns `null`.
  - `parse accepts and normalises`: `'#FFF'` becomes `'#ffffff'`; a valid system round-trips through `JSON.parse(JSON.stringify())` unchanged.
  - `css`: `schemeCss` of the generated system contains `[data-sf-scheme="dark"]{--sf-background:#3b1f4a;` and contains no `;}` sequence other than rule ends and no `<`.
- [ ] **Step 2:** Run `node --import ../../scripts/ts-resolve.mjs lib/color-logic.test.ts` from `apps/storefront`. Expected: fails, module not found.
- [ ] **Step 3:** Implement `lib/color-logic.ts` per the Interfaces block.
- [ ] **Step 4:** Run the test again. Expected: `color-logic.test.ts OK`.
- [ ] **Step 5:** Commit `feat(storefront): colour scheme logic: palettes, schemes, contrast and validation`.

### Task 2: Converting today's colours

**Files:**
- Create: `apps/storefront/lib/color-legacy-logic.ts`
- Test: `apps/storefront/lib/color-legacy-logic.test.ts`

**Interfaces:**
- Consumes: Task 1 types, `generateSchemes`, `parseColorSystem`; `THEME_SCHEMA` defaults (`lib/theme-schema.ts`).
- Produces:
  - `colorSystemFromLegacy(theme: Record<string, unknown> | null, colorMode: string | null | undefined): ColorSystem`
  - `effectiveColorSystem(theme: Record<string, unknown> | null, colorMode: string | null | undefined): ColorSystem`: `parseColorSystem(theme?.colors)` when valid, else the legacy conversion.
  - `HERO_DEFAULT_SCHEME = 'dark'` (the band that was `primary`).

Mapping (light, `auto` or unset mode; blank columns use `THEME_SCHEMA` defaults): palette `light`=background, `soft`=muted, `accent`=accent, `dark`=primary, `ink`=foreground; schemes from `generateSchemes`, then override the `light` scheme to `background:light, text:ink, headings:ink, button:dark, buttonText:light, accent:accent` (exactly today); `page: 'light'`; `header`/`footer` unset. Forced dark: palette `light`=dark_foreground, `soft`=dark_muted, `accent`=dark_accent, `dark`=dark_primary, `ink`=dark_background; override the `ink` scheme to `background:ink, text:light, headings:light, button:dark, buttonText:ink, accent:accent`; `page`, `header` and `footer` all `'ink'`.

- [ ] **Step 1: Write the failing tests:**
  - `legacy classic defaults`: `colorSystemFromLegacy(null, undefined)` → page `light`; resolved `light` colours equal `{ background:'#ffffff', text:'#1c2228', headings:'#1c2228', button:'#1c2228', buttonText:'#ffffff', accent:'#c9a96e' }`; resolved `dark` background `'#1c2228'`.
  - `legacy auto equals light`: mode `'auto'` gives the same system as mode `undefined`.
  - `legacy forced dark`: Weird Candy's row (`dark_background_color:'#0a0a0a'`, `dark_foreground_color:'#f5f5f5'`, `dark_primary_color:'#ffffff'`, `dark_accent_color:'#ff6a33'`, `dark_muted_color:'#1a1a1a'`), mode `'dark'` → `page`, `header`, `footer` are `'ink'`; resolved `ink` = `{ background:'#0a0a0a', text:'#f5f5f5', headings:'#f5f5f5', button:'#ffffff', buttonText:'#0a0a0a', accent:'#ff6a33' }`.
  - `effective prefers stored`: a valid `colors` value wins; an invalid one falls back to legacy.
  - `legacy output is valid`: every result passes `parseColorSystem`.
- [ ] **Step 2:** Run it; expect failure.
- [ ] **Step 3:** Implement per the mapping above.
- [ ] **Step 4:** Run it; expect `OK`.
- [ ] **Step 5:** Commit `feat(storefront): existing store colours convert to the new colour schemes`.

### Task 3: Storing colours

**Files:**
- Create: `migrations/20261209_store_theme_colors.sql`
- Modify: `packages/db/src/database.types.ts` (regenerate with `npm run sb-typegen -w @mcloud/web` after applying, or add `colors: Json | null` to `store_themes` Row/Insert/Update by hand if typegen is unavailable)
- Modify: `apps/storefront/app/(merchant)/org/[orgSlug]/[storeSlug]/settings/actions.ts`

**Interfaces:**
- Consumes: `parseColorSystem`.
- Produces: `updateStoreColors(slug: string, colors: unknown): Promise<{ error: string | null }>` (session, `requireStoreAccess`, `canManage`, `parseColorSystem` or `{ error: 'Those colours could not be saved.' }`, upsert `{ store_id, colors, updated_at }` on `store_id`, then `revalidateStore(slug)`).

- [ ] **Step 1:** Write the migration: `alter table public.store_themes add column if not exists colors jsonb;` plus a comment naming the shape (`ColorSystem` in `apps/storefront/lib/color-logic.ts`) and that the old colour columns are frozen.
- [ ] **Step 2:** Apply it: `npm run db:migrate`, then `npm run db:status` shows nothing pending.
- [ ] **Step 3:** Update `database.types.ts` as above.
- [ ] **Step 4:** Add `updateStoreColors` next to `updateStoreTheme`, matching its shape.
- [ ] **Step 5:** Run `npx turbo run typecheck --filter=@mcloud/storefront`. Expected: passes.
- [ ] **Step 6:** Commit `feat(storefront): stores can save a colour palette and schemes`.

### Task 4: The store wears its schemes

**Files:**
- Modify: `apps/storefront/app/(storefront)/store/[slug]/layout.tsx` (drop the 12 colour vars from `cssVars`; compute `effectiveColorSystem(theme, store.settings?.colorMode)`; emit `<style>{schemeCss(system)}</style>`; pass `colors` to `LayoutWrapper`)
- Modify: `apps/storefront/components/store/layout-wrapper.tsx` (root gets `schemeAttrs(system, system.page)`; remove `data-sf-mode`; pass header/footer attrs to nav and footer)
- Modify: `apps/storefront/components/store/store-nav.tsx`, `store-footer.tsx` (spread the attrs on `<nav>` / `<footer>`)
- Modify: `apps/storefront/lib/store-themes.ts` (each layout gets `colorDefaults: { header: string; footer: string }`: studio `{ header: 'light', footer: 'ink' }`, the rest `{ header: 'light', footer: 'light' }`; export `headerFooterSchemes(system, themeId): { header: string; footer: string }`)
- Modify: `apps/storefront/app/(storefront)/store/[slug]/storefront.css`, `store-themes.css`
- Modify: `apps/storefront/lib/brand.ts` (remove `colorModeFrom` once unused)
- Test: `apps/storefront/lib/store-themes-css.test.ts`, `apps/storefront/lib/store-themes.test.ts`, new `apps/storefront/lib/scheme-css.test.ts`

CSS changes:
- Replace both dark token blocks and the `html:has(...)` colour-scheme lines with one rule on `[data-sf-scheme]` that sets `background-color: var(--sf-background); color: var(--sf-foreground);` and re-derives `--sf-foreground-subtle`, `--sf-border`, `--sf-border-strong`, `--sf-muted` (`color-mix(in srgb, var(--sf-foreground) 6%, var(--sf-background))`), `--sf-secondary` (4%), `--sf-danger` (`color-mix(in srgb, #dc2626 85%, var(--sf-foreground))`) and `--sf-success` (same with `#16a34a`). Keep `.storefront-root` fallbacks for the six base tokens plus `--sf-heading` and `--sf-on-primary`.
- `[data-sf-tone="dark"]` sets `color-scheme: dark`; `[data-sf-tone="light"]` sets `color-scheme: light`.
- `.sf-heading` uses `var(--sf-heading)`; `.sf-btn-primary` text uses `var(--sf-on-primary)`; the hero fallback background and `.sf-logo-fallback` stop using `--sf-primary` as a background (`var(--sf-background)` and `var(--sf-heading)` respectively).
- Logo: `.sf-logo--dark` shows and `.sf-logo--light` hides inside `.sf-nav[data-sf-tone="dark"]` when a dark logo exists; replace the three `data-sf-mode` logo rules.
- Studio: the nav rule stays `2px solid var(--sf-foreground)`; replace the two dark-mode rules added on 2026-12-08 with `.sf-nav[data-sf-tone="dark"]` → `border-bottom-color: var(--sf-border-strong)`. Delete studio's footer colour rules (the footer now wears `ink`).
- Soft's alternating tint and the default footer tint keep their `color-mix` formulas; they now mix the element's own scheme tokens.

- [ ] **Step 1: Write the failing tests:**
  - `scheme-css.test.ts`: `storefront.css` contains no `data-sf-mode`, contains a `[data-sf-scheme]` rule declaring `--sf-border:` and `background-color: var(--sf-background)`, and `.sf-btn-primary` uses `--sf-on-primary`; `layout.tsx` does not contain `'--sf-primary': theme.`; `layout-wrapper.tsx` does not contain `data-sf-mode`.
  - In `store-themes-css.test.ts`, replace the dark-mode nav assertions with: a rule containing `data-sf-theme="studio"`, `.sf-nav[data-sf-tone="dark"]` and `border-bottom-color: var(--sf-border-strong)`; no studio rule sets the footer's `background-color`.
  - In `store-themes.test.ts`: `headerFooterSchemes(system, 'studio')` is `{ header:'light', footer:'ink' }` when the system leaves them unset, and returns the system's own ids when set; an unknown stored id resolves to `light`.
- [ ] **Step 2:** Run the three tests; expect failures.
- [ ] **Step 3:** Make the CSS, layout, wrapper, nav, footer and store-themes changes above.
- [ ] **Step 4:** Run the tests; expect `OK`. Run `npm test -w @mcloud/storefront` (includes `public-cache.test.ts`); expect all pass.
- [ ] **Step 5:** Start the dev server; screenshot Weird Candy and one classic store; compare with `before/`. Expected: classic store unchanged; Weird Candy dark with a dark header, dark footer and no white bar.
- [ ] **Step 6:** Commit `feat(storefront): the header, footer and page each wear a colour scheme`.

### Task 5: Sections wear schemes

**Files:**
- Modify: `packages/verticals/src/schema.ts` (add `| { id: string; type: 'scheme'; label: string }` to `SettingField`)
- Modify: `apps/storefront/lib/sections.ts` (`COMMON_SECTION_SCHEMA` gains `{ id: 'color_scheme', type: 'scheme', label: 'Colour scheme' }`; the hero schema gains `{ id: 'overlay', type: 'select', label: 'Darken photo', default: 'light', options: none/light/medium/strong }`; export `defaultSchemeFor(type: SectionType, system: ColorSystem): string` returning `HERO_DEFAULT_SCHEME` for `hero`, else `system.page`)
- Modify: `apps/storefront/lib/render-page.ts` (wrapper becomes `<div data-mcloud-section="n" data-sf-scheme=… data-sf-tone=…>` from `schemeAttrs(system, s.settings?.color_scheme ?? defaultSchemeFor(type, system))`; context gains `page_scheme` and `page_tone`; `renderPage` takes the system as a parameter, and its callers pass `effectiveColorSystem(...)`)
- Modify: `packages/liquid/themes/{classic,classic-2,soft,studio}/sections/hero.liquid` (the card gets `data-sf-scheme="{{ page_scheme }}" data-sf-tone="{{ page_tone }}"`; overlay: `none` drops the layout's overlay layer, `light` keeps it as today, `medium` and `strong` add a black layer at 0.25 and 0.45 on top; unknown values mean `light`)
- Modify: `apps/storefront/lib/section-validate.ts` if it rejects unknown settings keys (it validates types; confirm)
- Run: `npm run gen:manifest -w @mcloud/liquid`
- Test: `packages/liquid/src/section-variants.test.ts`, `apps/storefront/lib/render-page.test.ts` (create if absent)

- [ ] **Step 1: Write the failing tests:**
  - `render-page.test.ts`: rendering a page with sections `[{type:'hero',settings:{}},{type:'featured',settings:{color_scheme:'soft'}},{type:'featured',settings:{color_scheme:'"><script>'}}]` gives wrappers with `data-sf-scheme="dark"`, `data-sf-scheme="soft"` and `data-sf-scheme="light"` (unsafe id falls back) and the output contains no `<script>` from settings.
  - `section-variants.test.ts`: for each theme, hero with `overlay:'none'` contains no overlay layer, `overlay:'strong'` contains `rgba(0,0,0,0.45)`, and the card markup contains `data-sf-scheme=`.
- [ ] **Step 2:** Run both; expect failures.
- [ ] **Step 3:** Implement the changes above; run `npm run gen:manifest -w @mcloud/liquid`.
- [ ] **Step 4:** Run `npm test -w @mcloud/liquid` and `npm test -w @mcloud/storefront`; expect pass.
- [ ] **Step 5:** Commit `feat(storefront): every section can pick its own colour scheme`.

### Task 6: No more fixed colours on store pages

**Files (each hard-coded colour becomes a token: black/white surfaces → `--sf-background`/`--sf-foreground`/`--sf-primary`/`--sf-on-primary`; grey text → `--sf-foreground-subtle`; grey borders → `--sf-border`; red → `--sf-danger`; green → `--sf-success`; amber stars → `--sf-accent`; `text-muted-foreground` → `--sf-foreground-subtle`):**
- Modify: `apps/storefront/components/store/store-nav.tsx` (signed-in dot, cart badge), `WishlistButton.tsx`, `VerifyEmailCode.tsx`
- Modify: `apps/storefront/app/(storefront)/store/[slug]/account/login/page.tsx`, `account/register/page.tsx`, `account/layout.tsx`, `account/dashboard/page.tsx`, `orders/[orderNumber]/page.tsx`
- Modify: `packages/themes/src/classic/CheckoutPage.tsx`, `ReviewsSection.tsx`, `ProductsPage.tsx`, `BlogPostPage.tsx`, `BlogListPage.tsx`, `ServiceDetailsPage.tsx`
- Modify: `apps/storefront/app/(storefront)/not-found.tsx`; `packages/liquid/themes/*/sections/collections-grid.liquid` and `classic/templates/products.liquid` only where the white text is not over a photo
- Test: create `apps/storefront/lib/no-fixed-colours.test.ts`

- [ ] **Step 1: Write the failing test:** for each file above, read it and assert it matches none of `/\b(bg|text|border|fill)-(black|white|gray-\d+|red-\d+|green-\d+|amber-\d+)\b/`, `/#4CAF50|#ef4444|#425e7b/i`, `/text-muted-foreground/`, except lines that also contain `sf-allow-fixed` (a comment marker for white-on-photo). Message names the file and the match.
- [ ] **Step 2:** Run it; expect failures listing each file.
- [ ] **Step 3:** Replace each match as mapped above (inline `style` with `var(--sf-…)` or Tailwind arbitrary values like `bg-[var(--sf-primary)]`, matching the file's existing style).
- [ ] **Step 4:** Run the test and `npx turbo run typecheck --filter=@mcloud/storefront --filter=@mcloud/themes`; expect pass.
- [ ] **Step 5:** Commit `fix(storefront): login, account, checkout, reviews and order pages follow the store's colours`.

### Task 7: Presets carry palettes and schemes

**Files:**
- Modify: `apps/storefront/lib/theme-presets.ts`
- Modify: `apps/storefront/lib/store-themes.ts` (`presetForAdoption`)
- Test: `apps/storefront/lib/theme-presets.test.ts`, `apps/storefront/lib/store-themes.test.ts`

**Interfaces:**
- Produces: `ThemePreset` gains `colors: ColorSystem`; `values` keeps only fonts, radius and scale. Each preset's `colors` is `colorSystemFromLegacy(<its old light values>, 'light')`, except Noir, whose `page`, `header` and `footer` are its darkest scheme. `activePreset(theme, colors)` matches when `values` match and `colors` deep-equals.

- [ ] **Step 1: Write the failing tests:** every preset's `colors` passes `parseColorSystem`; `activePreset` of a store converted from the old Classic defaults is `classic`; Noir's resolved page scheme has `toneOf(background) === 'dark'`; `presetForAdoption` still adopts a store on untouched Classic.
- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run; expect pass.
- [ ] **Step 5:** Commit `feat(storefront): presets set a palette and colour schemes`.

### Task 8: Colours in the editor

**Files:**
- Create: `apps/storefront/app/(merchant)/org/[orgSlug]/[storeSlug]/settings/editor/colors-panel.tsx` (palette swatches; scheme list with previews; scheme panel with six jobs, each a palette-link picker or custom colour, a live preview card and readability warnings with a "Use <palette name>" fix; page/header/footer scheme selects; add, rename and delete for custom schemes)
- Create: `.../editor/scheme-picker.tsx` (the `scheme` field: options as preview chips showing sample text and a button; first option "Default (<name>)" clears the setting)
- Create: `.../editor/colors-ops.ts` with test `colors-ops.test.ts`: `setPalette(system, key, hex)`, `setJob(system, id, job, value)`, `addScheme(system, fromId)`, `renameScheme(system, id, name)`, `deleteScheme(system, id)` (refuses generated ids; clears references to fall back to light), all returning a new `ColorSystem`
- Modify: `.../editor/editor-client.tsx` (Theme tab: `ColorsPanel` replaces the Colours, Dark mode colours and Colour mode groups; post `{ type: 'mcloud:colors', system }` to the preview on change and on preview-ready; save calls `updateStoreColors` when `colors` changed)
- Modify: `.../editor/editor-state.ts` (`theme.colors` holds the system; `themePatch` skips `colors`; new action `{ type: 'colors'; system: ColorSystem }`, one undo step per change, coalesced like theme drags)
- Modify: `.../editor/page.tsx` (initial `colors` from `effectiveColorSystem`)
- Modify: `.../editor/settings-fields.tsx` (`case 'scheme'` renders `SchemePicker`, which needs the current system via props)
- Modify: `apps/storefront/lib/theme-schema.ts` (remove the twelve colour fields from what the editor renders: keep them exported as `LEGACY_COLOR_COLUMNS` for the conversion; `THEME_SCHEMA` keeps fonts, radius, scale)
- Modify: `apps/storefront/components/store/preview-listener.tsx` (on `mcloud:colors`: `parseColorSystem`, then replace the text of `<style id="sf-schemes">` with `schemeCss`, and update the scheme and tone attributes on the root, nav and footer; reject anything that fails to parse)
- Modify: `.../settings/brand/brand-settings-page.tsx`, `brand/page.tsx`, `brand-logic.ts` (remove the colour mode select and the read-only swatches; link to Editor → Theme → Colours)
- Test: `editor-state.test.ts` (colors action, undo, save dirty flag), `colors-ops.test.ts`, `theme-schema.test.ts` updated

- [ ] **Step 1: Write the failing tests:** `colors-ops.test.ts`: `setPalette` changes every linked job's resolved colour and none of the custom ones; `deleteScheme(sys,'light')` returns the system unchanged; deleting a custom scheme used by `header` resets `header` to undefined; `addScheme` refuses past 12. `editor-state.test.ts`: a `colors` action makes the doc dirty and undo restores the previous system; `themePatch` never includes `colors`.
- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement `colors-ops.ts` and the editor-state changes; run the tests to pass.
- [ ] **Step 4:** Build the panels and wiring above.
- [ ] **Step 5:** Run `npx turbo run typecheck lint test --filter=@mcloud/storefront --concurrency=1`; expect 0 errors and no new warnings.
- [ ] **Step 6:** Drive the editor with the dev server (needs a signed-in session: ask the owner for the dev-login code, or verify the panels against the preview route and leave the signed-in check for the owner). Check: changing a palette colour recolours the preview without a reload; giving the hero "Ink" reloads the preview with a dark hero; a hard-to-read pair shows the warning and the fix works; Save persists and the public page matches after reload.
- [ ] **Step 7:** Commit `feat(storefront): merchants edit their palette and colour schemes in the editor`.

### Task 9: Verify and merge

- [ ] **Step 1:** Screenshot every store from Task 0 into `docs/test-runs/2026-12-08-colour-schemes/after/`; compare side by side. Expected: light stores close enough (only tinted blends may shift); forced-dark stores dark with no white bar or white hero. Record per-store results in the README.
- [ ] **Step 2:** With no dev server running: `npx turbo run typecheck lint test --concurrency=1`. Expected: all tasks succeed, lint 0 errors.
- [ ] **Step 3:** `NODE_ENV=production npx turbo run build --concurrency=1 --filter=@mcloud/storefront`. Expected: build succeeds.
- [ ] **Step 4:** Update `docs/CLEANUP.md` (frozen colour columns to drop later) and `apps/storefront/ENV.md` only if env changed (it should not).
- [ ] **Step 5:** Commit the test-run notes: `docs(storefront): colour schemes before and after screenshots`.
- [ ] **Step 6:** `git switch staging && git merge --no-ff feat/colour-schemes`; confirm `apps/storefront/next.config.ts` is still the owner's uncommitted change and untouched.
