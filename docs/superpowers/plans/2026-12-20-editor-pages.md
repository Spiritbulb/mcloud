# Editor Pages Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Merchants create, edit, order, publish and remove several pages per site from the Editor, starting from page templates, within a per-plan page limit.

**Architecture:** The Editor's document grows from Home's `sections` to every page of the store (`pages: EditorPage[]`), with the open page as view state. One server action, `savePages`, applies a validated diff (inserts, updates, deletes) planned by a pure function. Every page, public or preview, renders through the existing `StoreHome` renderer, which gains a `pageSlug`, so custom pages get products and the preview can show any page, drafts included.

**Tech Stack:** Next 16 App Router (server actions), React 19, TypeScript 6, Supabase (service-role, server only), Liquid sections, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-20-editor-pages-design.md`

## Global Constraints

- Plan limits, counting Home: Free 3, Hobby 10, Pro unlimited (`Infinity`). Only NEW pages above the limit are refused; a downgraded store keeps and edits what it has. Duplicate counts as adding. Drafts count.
- Slugs: lowercase letters, digits and hyphens; 1 to 60 chars; unique per store; never `''` except Home. Home cannot be deleted, re-slugged, unpublished, moved from position 0, or taken out of the menu.
- A new page starts unpublished and `showInNav: false`. Publishing sets `showInNav: true` by default. Save never publishes by itself.
- Hero slides and gallery photos stay store-wide; the Editor labels Hero and Gallery "Same on every page".
- Nothing new under `app/(storefront)/store/[slug]` may read cookies, headers or searchParams outside `-preview` (`public-cache.test.ts`).
- The schema change starts as a file in `migrations/`. `database.types.ts`: splice the new column by hand (typegen output drifts).
- Every server action: `getSession`, `requireStoreAccess`, `canManage`, queries scoped by `store_id`, `revalidateStore(slug)` after a write.
- Pure logic in `*-logic.ts` / `*-ops.ts` with a sibling `*.test.ts` (`node:test` + `assert/strict`). Match each file's indentation and quotes.
- Merchant-facing copy: no em dashes.
- Commits: `type(scope): summary`, no Co-Authored-By lines. Run `npx turbo run typecheck lint test --concurrency=1` before calling a task done (low-RAM machine).

## Review Focus

1. **Two pages swap addresses in one save** (About→contact, Contact→about): per-row updates hit the `(store_id, slug)` unique index mid-save. Expect a clear refusal, not a half-applied save. Pinned in Task 4 (`swapped slugs are refused`).
2. **A stale or hostile tab sends a page id belonging to another store**, or deletes Home. Expect refusal; nothing written. Pinned in Task 4.
3. **Undo after adding or deleting a page while that page is open**: the open page id no longer exists. Expect the Editor to fall back to Home, not crash. Pinned in Task 6 (`currentPageAfter`).
4. **A page with all sections deleted.** Expect the same "a page needs at least one section" guard as Home, and the server to refuse an empty page. Pinned in Task 4.
5. **Paid sections moved between pages or a page with paid sections duplicated.** Moving is not new; duplicating is. Pinned in Task 4 (plan check over all pages as one multiset).

---

## File map

| File | Responsibility |
|---|---|
| `packages/merchant/src/plans.ts` | `PlanLimits.pages` |
| `apps/storefront/lib/page-slug-logic.ts` (+test) | slug from title, slug validity |
| `migrations/20261220_pages_show_in_nav.sql` | `show_in_nav` column |
| `apps/storefront/lib/pages.ts` | nav filter; `getPage` with drafts for preview |
| `apps/storefront/app/(storefront)/store/[slug]/store-home.tsx` | render any page (`pageSlug`) |
| `apps/storefront/app/(storefront)/store/[slug]/p/[pageSlug]/page.tsx` | delegate to `StoreHome` |
| `apps/storefront/app/(storefront)/store/[slug]/-preview/page.tsx` | `page` param |
| `apps/storefront/app/(merchant)/.../settings/pages-save-logic.ts` (+test) | pure validation and write plan |
| `apps/storefront/app/(merchant)/.../settings/actions.ts` | `savePages`; remove `updatePageSections`, `checkSectionsPlan` |
| `.../settings/editor/page-ops.ts` (+test) | pure ops on `EditorPage[]` |
| `.../settings/editor/editor-state.ts` (+test) | doc holds pages; `pagesChanges` |
| `.../settings/editor/page.tsx` | load all pages |
| `.../settings/editor/editor-client.tsx` | current page, switcher, save, preview src |
| `.../settings/editor/pages-panel.tsx` | Pages tab UI |
| `.../settings/editor/add-page-dialog.tsx` | template picker + title |
| `packages/verticals/src/page-templates.ts` (+test) | page template data |

`...` = `apps/storefront/app/(merchant)/org/[orgSlug]/[storeSlug]`.

---

### Task 1: Page limit and slug rules

**Files:**
- Modify: `packages/merchant/src/plans.ts`, its test file (`plans.test.ts`, create if absent)
- Create: `apps/storefront/lib/page-slug-logic.ts`, `apps/storefront/lib/page-slug-logic.test.ts`

**Interfaces:**
- Produces: `PLAN_LIMITS[plan].pages: number` (3, 10, `Infinity`).
- Produces: `slugFromTitle(title: string): string`, `isValidPageSlug(slug: string): boolean`, `uniqueSlug(base: string, taken: readonly string[]): string`.

- [ ] **Step 1: Write the failing tests**

```ts
// plans
assert.equal(PLAN_LIMITS.free.pages, 3)
assert.equal(PLAN_LIMITS.hobby.pages, 10)
assert.equal(PLAN_LIMITS.pro.pages, Infinity)

// page-slug-logic
test('slugFromTitle', () => {
  assert.equal(slugFromTitle('About us'), 'about-us')
  assert.equal(slugFromTitle('  Eid Sale 2026!! '), 'eid-sale-2026')
  assert.equal(slugFromTitle('Café & Crème'), 'cafe-creme')
  assert.equal(slugFromTitle('!!!'), 'page')
  assert.equal(slugFromTitle('a'.repeat(80)).length, 60)
})
test('isValidPageSlug', () => {
  for (const ok of ['about', 'eid-sale-2026', 'a']) assert.equal(isValidPageSlug(ok), true)
  for (const bad of ['', 'About', 'a b', '-a', 'a-', 'a--b', 'a/b', 'x'.repeat(61)]) assert.equal(isValidPageSlug(bad), false)
})
test('uniqueSlug', () => {
  assert.equal(uniqueSlug('about', []), 'about')
  assert.equal(uniqueSlug('about', ['about', 'about-2']), 'about-3')
})
```

- [ ] **Step 2: Run, expect FAIL** — `node --import ./scripts/ts-resolve.mjs apps/storefront/lib/page-slug-logic.test.ts` (from repo root is fine for lib paths; for the merchant test run from `packages/merchant`).

- [ ] **Step 3: Implement.** Add `pages: number` to `PlanLimits`. Slug: NFKD-normalise, strip combining marks, lowercase, non-`[a-z0-9]` runs to one hyphen, trim hyphens, cut to 60 and re-trim, empty → `'page'`. Valid = `/^[a-z0-9]+(-[a-z0-9]+)*$/` and length ≤ 60.

- [ ] **Step 4: Run, expect PASS.**

- [ ] **Step 5: Commit** — `feat(storefront): page limits per plan and page address rules`

---

### Task 2: `show_in_nav` column and the nav filter

**Files:**
- Create: `migrations/20261220_pages_show_in_nav.sql`
- Modify: `packages/db/src/database.types.ts` (splice `show_in_nav: boolean` into `pages` Row, `show_in_nav?: boolean` into Insert and Update)
- Modify: `apps/storefront/lib/pages.ts`

**Interfaces:**
- Produces: `getNavPages` excludes pages with `show_in_nav = false`.
- Produces: `getPage(storeId: string, slug: string, opts: { drafts: boolean }): Promise<PageRow | null>`; `getPublishedPage(storeId, slug)` stays as `getPage(storeId, slug, { drafts: false })`.

- [ ] **Step 1: Write the migration**

```sql
-- Pages the merchant keeps out of the menu (drafts, campaign pages). Default true keeps
-- every existing published page in the nav, so no live site changes.
alter table public.pages add column if not exists show_in_nav boolean not null default true;
```

- [ ] **Step 2: Splice the types and change `getNavPages` to add `.eq('show_in_nav', true)`; add `getPage` (omit the `is_published` filter when `drafts`).**

- [ ] **Step 3: Apply and verify.** `npm run db:status` lists the file; `npm run db:migrate` applies it (dev database, `DATABASE_URL` in `.env`). Ask the user before applying to any shared database.

- [ ] **Step 4: Typecheck** — `npx turbo run typecheck --filter=@mcloud/storefront`. Expected: 0 errors.

- [ ] **Step 5: Commit** — `feat(storefront): pages can stay out of the menu`

---

### Task 3: One renderer for every page, preview of any page

**Files:**
- Modify: `apps/storefront/app/(storefront)/store/[slug]/store-home.tsx`
- Modify: `apps/storefront/app/(storefront)/store/[slug]/p/[pageSlug]/page.tsx`
- Modify: `apps/storefront/app/(storefront)/store/[slug]/-preview/page.tsx`

**Interfaces:**
- Consumes: `getPage` (Task 2).
- Produces: `HomeProps.pageSlug?: string` (default `''`). `-preview` accepts `?page=<slug>`; absent means Home. Task 6 builds this URL.

- [ ] **Step 1: `StoreHome` takes `pageSlug`.** Rules:
  - Home (`''`): unchanged (fallback to `defaultHomeSections()`).
  - Other page, not previewing: `getPage(..., { drafts: false })`; missing or no sections → `notFound()`.
  - Other page, previewing: `getPage(..., { drafts: true })`; the `preview` sections override as today; if neither a row nor `preview` sections exist → `notFound()`.
  - The products, collections, featured and services reads stay as they are, so custom pages now get products.
- [ ] **Step 2: `/p/[pageSlug]/page.tsx` renders `<StoreHome slug={slug} pageSlug={pageSlug} />`.** Keep its `generateMetadata`, `revalidate` and `generateStaticParams`; delete its own render code and unused imports.
- [ ] **Step 3: `-preview` reads `page` from `searchParams` and passes it as `pageSlug`.**
- [ ] **Step 4: Verify.** `npm test -w @mcloud/storefront` (includes `public-cache.test.ts`): PASS. With `npm run dev`, open a store's `/p/<slug>` that has a Featured section: products show.
- [ ] **Step 5: Commit** — `fix(storefront): extra pages show products, and the preview can show any page`

---

### Task 4: Saving pages, server side

**Files:**
- Create: `.../settings/pages-save-logic.ts`, `.../settings/pages-save-logic.test.ts`
- Modify: `.../settings/actions.ts`

**Interfaces:**
- Consumes: `isValidPageSlug` (Task 1), `PLAN_LIMITS`, `limitMessage`, `newOverPlan`, `refusalMessage`, `validateSectionTypes`.
- Produces (used by Task 6):

```ts
export type PageWrite = {
  id: string; slug: string; title: string; position: number
  isPublished: boolean; showInNav: boolean
  sections: { type: string; settings?: Record<string, unknown> }[]
}
export type PagesChanges = { upserts: PageWrite[]; deletes: string[] }
export type StoredPage = PageWrite  // as read from the db, mapped to camelCase

export type SavePlan =
  | { error: string; needsPlan?: boolean }
  | { error: null; inserts: PageWrite[]; updates: PageWrite[]; deletes: string[] }

export function planPagesSave(input: {
  stored: StoredPage[]; changes: PagesChanges; plan: Plan
  registry: PlanRegistry; knownTypes: readonly string[]
}): SavePlan

// actions.ts
export async function savePages(slug: string, changes: PagesChanges): Promise<ActionResult & { needsPlan?: boolean }>
```

- [ ] **Step 1: Write the failing tests** (`pages-save-logic.test.ts`). Build `stored` as Home + About; registry and known types from a small fixture as `actions.pages.test.ts` does. One test each:
  - `updates an existing page` → `updates` has it, `inserts` empty.
  - `inserts a new page with a fresh uuid` → in `inserts`.
  - `refuses an id that is not a uuid` → `error`.
  - `refuses deleting Home`, `refuses re-slugging Home`, `refuses unpublishing or hiding Home`, `refuses Home off position 0`.
  - `refuses a bad slug` (`'About Us'`) and `refuses a duplicate slug` (two pages `about`).
  - `swapped slugs are refused` (About→`contact`, Contact→`about` in one save) with message `'Two pages swapped addresses. Change one, save, then change the other.'`.
  - `refuses an empty page` (`sections: []`) with `'A page needs at least one section.'`.
  - `refuses an unknown section type`.
  - `delete ignores ids not in stored` (another store's id) → not in `deletes`.
  - Limits, on `free`: 3 stored, adding a 4th → `{ error: limitMessage('free', 'pages', 3), needsPlan: true }`. 5 stored (a downgraded store), editing all 5 → OK. 5 stored, delete 1 and add 1 → OK (5 is not above the 5 it had). 5 stored, add 1 → refused. `pro` with 50 → OK.
  - Paid sections: plan check runs `newOverPlan` over ALL next pages' sections concatenated vs ALL stored concatenated. Moving a paid section from Home to About → OK; duplicating a page holding a paid section above plan → refused with `needsPlan: true`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement `planPagesSave`.** Next state = stored, minus valid deletes, with upserts applied by id. Validate the next state as a whole (Home invariants, slugs, uniqueness, non-empty, types via `validateSectionTypes(next, storedSameIdOr[], known)`). Swap detection: an update whose new slug equals another stored page's current slug. Limit: `next.length > limit && next.length > stored.length`. Paid check as above.
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Implement `savePages`** in `actions.ts`: auth as `updatePageSections` does; read stored rows (`id, slug, title, position, is_published, show_in_nav, sections`) for the store; if the store has no Home row, treat the Home in `upserts` as an insert. Run `planPagesSave`; then write deletes (`.in('id', deletes).eq('store_id', …).neq('slug', '')`), updates (each `.eq('id').eq('store_id')`), inserts (with `store_id`). Stop at the first error and return it. `revalidateStore(slug)` if anything was written.
- [ ] **Step 6: Typecheck and test** — `npx turbo run typecheck test --filter=@mcloud/storefront --concurrency=1`: PASS.
- [ ] **Step 7: Commit** — `feat(storefront): save a store's pages in one validated action`

---

### Task 5: Page templates

**Files:**
- Create: `packages/verticals/src/page-templates.ts`, `packages/verticals/src/page-templates.test.ts`
- Modify: `packages/verticals/src/index.ts` (re-export), `SeedSection` gains `settings?: Record<string, unknown>`

**Interfaces:**
- Produces: `PAGE_TEMPLATES: readonly PageTemplate[]` where `PageTemplate = { id: 'blank' | 'about' | 'contact' | 'faq' | 'landing'; name: string; description: string; title: string; sections: SeedSection[] }`.

- [ ] **Step 1: Failing test:** ids are exactly `['blank','about','contact','faq','landing']`; every template has ≥ 1 section; `blank` is `[{ type: 'story' }]`; `landing` starts with `promo` and contains no `hero` or `gallery`; no template contains `hero` or `gallery`; no string anywhere contains `—`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Write the data.** About: story, columns, testimonials. Contact: contact, location. FAQ: faq, contact. Landing: promo, featured, signup. Give each section real-looking copy through `settings` (keys must exist in the section's schema in `apps/storefront/lib/sections.ts`; check them).
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** — `feat(verticals): page templates for About, Contact, FAQ and a landing page`

---

### Task 6: The Editor's document holds every page

**Files:**
- Create: `.../settings/editor/page-ops.ts`, `.../settings/editor/page-ops.test.ts`
- Modify: `.../settings/editor/editor-state.ts`, `.../settings/editor/editor-state.test.ts`

**Interfaces:**
- Consumes: `PageWrite`, `PagesChanges` (Task 4).
- Produces:

```ts
// page-ops.ts
export type EditorPage = { id: string; slug: string; title: string; isPublished: boolean; showInNav: boolean; sections: Section[] }
export type PageOp =
  | { op: 'add'; page: EditorPage }                 // appended at the end
  | { op: 'duplicate'; id: string; newId: string }  // copy after the original: title "<title> copy", unique slug, unpublished, out of menu
  | { op: 'delete'; id: string }                    // never Home
  | { op: 'move'; id: string; to: number }          // never Home, never to 0
  | { op: 'rename'; id: string; title: string }
  | { op: 'reslug'; id: string; slug: string }      // never Home
  | { op: 'publish'; id: string; published: boolean } // publishing sets showInNav true; unpublishing sets it false
  | { op: 'menu'; id: string; inNav: boolean }      // never Home
export function applyPageOp(pages: EditorPage[], op: PageOp): EditorPage[]  // returns the same array when nothing changes
export function currentPageAfter(pages: EditorPage[], current: string): string // current if present, else Home's id

// editor-state.ts
export type EditorDoc = { theme: Record<string, unknown>; settings: Settings; pages: EditorPage[] }
// section-field and section-op actions gain `page: string` (an EditorPage id)
// new action: { type: 'page-op'; op: PageOp }
export function sectionsOf(doc: EditorDoc, pageId: string): Section[]
export function pagesChanges(saved: EditorPage[], present: EditorPage[]): PagesChanges  // position = array index
// 'saved' action: `sections: boolean` becomes `pages: boolean`
```

- [ ] **Step 1: Failing tests, `page-ops.test.ts`:** one per op above, including each "never Home" rule returning the same array; `duplicate` deep-copies sections (editing the copy leaves the original); `currentPageAfter` falls back to Home after the open page is deleted.
- [ ] **Step 2: Failing tests, `editor-state.test.ts`:** update existing tests to the new doc shape; add: a `section-field` on About leaves Home untouched; undo of a `page-op` delete restores the page; `pagesChanges` reports only changed pages, new pages as upserts, removed ids as deletes, and a move as upserts of every page whose index changed; `isDocDirty` false after `saved` with `pages: true`.
- [ ] **Step 3: Run, expect FAIL.**
- [ ] **Step 4: Implement.** `keyOf` for `section-field` includes the page id. `page-op` is always its own undo step.
- [ ] **Step 5: Run, expect PASS.**
- [ ] **Step 6: Commit** — `refactor(storefront): the Editor's document holds every page`

---

### Task 7: Editor wiring: load, switch, preview, save

**Files:**
- Modify: `.../settings/editor/page.tsx`, `.../settings/editor/editor-client.tsx`
- Modify: `.../settings/actions.ts` (delete `updatePageSections`, `checkSectionsPlan` once unused; grep first)

**Interfaces:**
- Consumes: Tasks 3, 4, 6.
- Produces: `EditorClient` props `pages: EditorPage[]` (replaces `sections`), and `currentPage` state used by Task 8.

- [ ] **Step 1: `page.tsx` loads every page** of the store ordered by `position` (`id, slug, title, is_published, show_in_nav, sections`), mapped to `EditorPage`. With no Home row, prepend Home `{ id: crypto.randomUUID(), slug: '', title: 'Home', isPublished: true, showInNav: true, sections: defaultHomeSections() }`.
- [ ] **Step 2: `editor-client.tsx`:**
  - `const [currentPage, setCurrentPage] = useState(homeId)`; after every dispatch, `setCurrentPage(currentPageAfter(...))`.
  - Replace every `doc.sections` / `present.sections` with `sectionsOf(doc, currentPage)`; pass `page: currentPage` on `section-field` and `section-op`.
  - Switching page closes the open section panel and resets `scrollY`.
  - Toolbar's "Home page" label becomes a page switcher (a select or menu listing page titles, current marked, drafts suffixed "Draft").
  - `buildSrc`: add `page=<slug>` for non-Home; `preview` carries the current page's sections when they differ from saved OR the page is unsaved/unpublished.
  - Save: replace `checkSectionsPlan` + `updatePageSections` with one `savePages(slug, pagesChanges(base.pages, snapshot.pages))` when changes are non-empty, run BEFORE the theme, settings and colour writes; if it returns an error, stop (nothing else written), show it, `setNeedsPlan(!!res.needsPlan)`.
- [ ] **Step 3: Remove the old actions** after `grep -rn "updatePageSections\|checkSectionsPlan" apps packages` shows no callers; fix the comment in `lib/section-plans.ts`.
- [ ] **Step 4: Verify.** `npx turbo run typecheck lint test --concurrency=1`: PASS. In dev: edit Home, save, reload: kept. Paid-section refusal still shows "Go to Billing".
- [ ] **Step 5: Commit** — `feat(storefront): the Editor edits any page of the site`

---

### Task 8: The Pages tab and Add page

**Files:**
- Create: `.../settings/editor/pages-panel.tsx`, `.../settings/editor/add-page-dialog.tsx`
- Modify: `.../settings/editor/editor-client.tsx` (third tab), `.../settings/editor/add-section-dialog.tsx`, the section panel in `editor-client.tsx`

**Interfaces:**
- Consumes: `PageOp`, `EditorPage`, `PAGE_TEMPLATES`, `slugFromTitle`, `uniqueSlug`, `isValidPageSlug`, `PLAN_LIMITS`, `seedSection`.
- Produces: `<PagesPanel pages current plan savedCount onOpen(id) onOp(op) onAdd() />`, `<AddPageDialog open taken onClose onPick(page: EditorPage) />`.

- [ ] **Step 1: `PagesPanel`.** Two groups, "In the menu" (Home first, fixed, no drag handle) and "Not in the menu". Drag within and between groups (reuse the section list's drag pattern) dispatches `move` and `menu`. Rows show title and a "Draft" tag when unpublished. Clicking a row opens the page (sets current, switches to Sections tab). Row menu: Rename, Change address, Duplicate, Publish/Unpublish, Delete (ConfirmDialog; hidden for Home). "Change address" on a published page shows `Links you have already shared to /p/<old> will stop working.` and validates with `isValidPageSlug` and uniqueness inline. Add page button shows the next plan's badge when `pages.length >= PLAN_LIMITS[plan].pages` (same badge style as paid sections).
- [ ] **Step 2: `AddPageDialog`.** Template cards (name, description), then a title field prefilled with the template's `title`; the address preview `/p/<slug>` updates as they type (`uniqueSlug(slugFromTitle(title), taken)`). Create builds `EditorPage` with `crypto.randomUUID()`, `isPublished: false`, `showInNav: false`, sections = each template section's `seedSection(type)` settings merged with the template's `settings`.
- [ ] **Step 3: "Same on every page".** In the section panel for `hero` and `gallery`, a `Notice` (tone info): `Slides and photos here are the same on every page.` In the add-section dialog, append `Same on every page.` to those two descriptions. Keep the type list in one exported constant `STORE_WIDE_SECTIONS = ['hero', 'gallery']` in `page-ops.ts`.
- [ ] **Step 4: Publish from the page.** When the current page is a draft, the toolbar shows a `Publish` button beside the page switcher that dispatches `publish` (still needs Save).
- [ ] **Step 5: Verify in dev (with the user watching).** Free store: add About and Contact, save, they are drafts and not on the live site; publish About, save: in the live menu at `/p/about`; add a 4th page: badge shows, Save refused with Go to Billing; reorder menu, save, live nav order matches; delete Contact, undo, it returns; Hero on About shows Home's slides with the notice. Take screenshots with `/run-mcloud`.
- [ ] **Step 6: Full check** — `npx turbo run typecheck lint test --concurrency=1` and, since routing changed, `NODE_ENV=production npx turbo run build --concurrency=1`.
- [ ] **Step 7: Docs and commit.** Add a short "Pages" paragraph to `docs/architecture.md` (or wherever the Editor is described; grep), tick roadmap items if any. Commit — `feat(storefront): add, publish and arrange pages in the Editor`
