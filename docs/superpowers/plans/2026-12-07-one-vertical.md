# One Vertical (shop) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove the `ngo` and `events` verticals and everything that branches on them, and delete the two hand-made NGO stores, so `shop` is the only kind of store.

**Architecture:** Delete from the leaves inward so `tsc` stays green after every task: apps first (web, then the storefront's public site and dashboard), then the Liquid templates' NGO branches, then `@mcloud/merchant`, then `@mcloud/verticals` last. The database migration comes after the code, because the deployed code must stop reading the donation totals before the function stops returning them.

**Tech Stack:** TypeScript 6, Next 16, Liquid (`packages/liquid`), Postgres (Supabase) via hand-written SQL in `migrations/`, `node:test` tests run by `scripts/run-tests.mjs`.

**Spec:** `docs/superpowers/specs/2026-12-07-one-vertical-design.md`

## Global Constraints

- The only stores deleted are slugs `spiritbulb-foundation` and `kfs`, and only where `type = 'ngo'` (user approved 2026-12-07).
- No shop's data, pages, orders or rendered output changes. No page today uses the sections `campaigns`, `programs`, `impact`, `mission`, `contact`, `upcoming-events` or `past-events` (checked 2026-12-07).
- The `@mcloud/verticals` package stays (default pages, nav). `stores.type` stays, constrained to `'shop'`.
- Every DB change is a file in `migrations/` first (AGENTS.md); `store_overview_totals` is redefined from its latest file, `migrations/20261204_paid_revenue.sql`.
- After editing any `*.liquid`, run `npm run gen:manifest -w @mcloud/liquid`.
- Match each file's indentation and quote style. Commit subjects follow `type(scope): summary`; no Co-Authored-By lines.
- This machine has ~7 GB RAM: run `npx turbo run typecheck lint test --concurrency=1`, never alongside a dev server; build with `NODE_ENV=production npx turbo run build --concurrency=1`.
- Lint stays at 0 errors and adds no warnings.

## Review Focus

1. **A store row still typed `ngo` reaches new code** (the code deploys before the migration runs): `getVertical('ngo')` must return the shop vertical and nothing may throw. Test in Task 6.
2. **Leftover `settings.campaigns` JSON on a shop**: the hero must render the shop's `#products` button, never a donate button. Test in Task 2.
3. **Page JSON naming a removed section type** (an old draft or a future import): rendering skips it and the rest of the page renders. Test in Task 3.
4. **The migration run twice, or on a database where the stores are already gone**: it must succeed and change nothing the second time. Checked in Task 7.
5. **Old URLs**: `POST /api/store/[slug]/donate` and the NGO docs guide return 404, not a 500. Checked in Tasks 3 and 1.

---

### Task 1: Web app (apps/web) without donations or NGO copy

**Files:**
- Modify: `apps/web/app/(merchant)/org/[orgSlug]/(org)/overview-logic.ts`, `overview-logic.test.ts`, `overview-view.tsx`, `page.tsx` (drop `DonationTotal`, `SalesSummary.donations`, the donations tile)
- Modify copy: `apps/web/app/(marketing)/home/page.tsx`, `contact/contact-client.tsx`, `docs/page.tsx`, `docs/guides/page.tsx`, `apps/web/app/opengraph-image.tsx`, `apps/web/app/dev-ui/org-overview/page.tsx`, `apps/web/components/admin/admin-nav.tsx`, `apps/web/components/admin/webhooks-client.tsx` (only NGO/donation wording; `utm_campaign` in `lib/analytics-logic.ts` is unrelated, leave it)
- Delete: `apps/web/content/guides/collect-donations-online-for-your-ngo.mdx`; remove its entry from `apps/web/content/guides/index.ts` and `apps/web/lib/guides.ts`

**Interfaces:**
- Produces: `SalesSummary = { sales: CurrencyRevenue[] }` (no `donations`). Stops importing `isCompletedDonation` from `@mcloud/merchant`, so Task 5 can delete it.

- [ ] **Step 1:** In `overview-logic.test.ts`, delete the donation cases and assert `Object.keys(salesSummary(orders, now))` deep-equals `['sales']`. Run `node --import ../../scripts/ts-resolve.mjs "app/(merchant)/org/[orgSlug]/(org)/overview-logic.test.ts"` from `apps/web`: FAIL.
- [ ] **Step 2:** Remove the donation branch from `overview-logic.ts` and its uses in `overview-view.tsx`/`page.tsx`. Rerun: PASS.
- [ ] **Step 3:** Reword NGO/donation copy in the listed files to shops only ("merchants", "shops"); delete the guide and its two index entries.
- [ ] **Step 4:** `grep -rniE "ngo|donat" apps/web --include=*.ts --include=*.tsx --include=*.mdx | grep -v CHANGELOG` prints nothing; `npm run typecheck -w @mcloud/web && npm run lint -w @mcloud/web && npm test -w @mcloud/web` pass. `CHANGELOG.md` is history: leave it.
- [ ] **Step 5:** Commit `refactor(web): drop donation totals and NGO copy`.

### Task 2: Liquid templates without NGO sections or giving branches

**Files:**
- Delete in each of `packages/liquid/themes/{classic,classic-2,soft,studio}/sections/`: `campaigns.liquid`, `programs.liquid`, `impact.liquid`, `mission.liquid`, `contact.liquid` (whichever exist)
- Modify: every `hero.liquid` (4 themes): remove `is_giving`/`lead_campaign` and the `{% else %}` "#contact" branch; the CTA is always the `#products` link (today's `store.commerce` branch), with no `store.commerce` condition
- Delete tests: `packages/liquid/src/campaigns-section.test.ts`, `packages/liquid/src/ngo-sections.test.ts`
- Modify tests: `packages/liquid/src/section-variants.test.ts`, `hero-slide-init.test.ts` (drop NGO/campaign cases)
- Regenerate: `packages/liquid/src/themes-manifest.ts`

**Interfaces:**
- Produces: templates no longer read `campaigns` or `store.commerce` from the render context, so Task 3 can stop providing them.

- [ ] **Step 1:** Add to `hero-slide-init.test.ts` (or the existing hero render test) `hero renders the products link even when campaigns are passed`: render each theme's hero with `{ slides: [{ title: 'Hi', buttonText: 'Shop' }], campaigns: [{ id: 'c1', title: 'Old' }], store: {} }` and assert the HTML contains `href="#products"` and does not contain `sf-donate`. Run it: FAIL (no `store.commerce` → today it renders `#contact`).
- [ ] **Step 2:** Edit the four hero templates and delete the section files listed. Run `npm run gen:manifest -w @mcloud/liquid`.
- [ ] **Step 3:** `npm test -w @mcloud/liquid` and `npm run typecheck -w @mcloud/liquid`: PASS (the manifest test passes because the manifest was regenerated).
- [ ] **Step 4:** Commit `refactor(liquid): remove NGO sections and the hero's giving branch`.

### Task 3: Storefront public site without donate, campaigns or NGO sections

**Files:**
- Delete: `apps/storefront/app/api/store/[slug]/donate/` (route, `donate-logic.ts`, test), `apps/storefront/app/(storefront)/store/[slug]/DonateIsland.tsx`, `donate-island-logic.ts`, `donate-island-logic.test.ts`, `apps/storefront/lib/campaigns.ts`, `campaigns.test.ts`
- Modify: `apps/storefront/lib/sections.ts` (+ `sections.test.ts`): remove registry entries `campaigns`, `programs`, `impact`, `mission`, `contact`, `upcoming-events`, `past-events`
- Modify: `apps/storefront/lib/liquid-context.ts` (stop passing `campaigns` and `store.commerce`), `lib/hero.ts`/`hero.test.ts`, `lib/store-themes.ts`/test, `lib/render-page.test.ts`, `lib/content-draft.ts`/test, `lib/orders.ts`/test (`source` becomes `'storefront'` only), `lib/payment-trigger.ts` (comments), `app/(storefront)/store/[slug]/store-home.tsx`, `p/[pageSlug]/page.tsx`, `[product-slug]/page.tsx`, `lib/analytics.ts`, `components/store/{layout-wrapper,editor-bridge,store-nav,order-settings}.tsx`, `components/store/order-logic.ts`/test, `app/api/store/[slug]/analytics/route.ts`, `public-cache.test.ts` (drop the donate route from its lists)

**Interfaces:**
- Consumes: Task 2 (templates no longer need `campaigns`/`store.commerce`).
- Produces: no storefront code imports `isDonation`, `isCompletedDonation` or `is_donation` handling from `@mcloud/merchant`; `orders.ts` `source: 'storefront'`.

- [ ] **Step 1:** In `lib/render-page.test.ts`, add `a page naming a removed section type renders the rest`: render a page with sections `[{ type: 'campaigns' }, { type: 'hero', ... }]` and assert the output contains the hero and no error is thrown. Run it: PASS or FAIL. Either way it must PASS after Step 2 (it pins Review Focus 3).
- [ ] **Step 2:** Delete and edit the listed files. Unknown section types must go through the registry's existing unknown-type path (skip), not a new one.
- [ ] **Step 3:** `npm run typecheck -w @mcloud/storefront`, `npm test -w @mcloud/storefront`: PASS. `grep -rnE "isDonation|is_donation|campaign|DonateIsland" apps/storefront --include=*.ts --include=*.tsx | grep -v "(merchant)"` prints nothing.
- [ ] **Step 4:** Commit `refactor(storefront): remove the donate flow and NGO sections`.

### Task 4: Store dashboard and /start without NGO branches

**Files:**
- Modify: `apps/storefront/app/(merchant)/org/[orgSlug]/[storeSlug]/settings/` — `settings-shell.tsx`, `settings-home-client.tsx`, `overview-logic.ts`/test, `setup-checklist-logic.ts`/test (drop the `campaign` step, `campaignCount`, the `commerce` parameter, `DONATIONS_GUIDE`), `setup-checklist.tsx`, `trend-panel.tsx`, `actions.ts`/`actions.pages.test.ts`, `editor/{add-section-dialog,editor-client,editor-state,item-ops,page,section-content,section-seeds}.ts(x)` and their tests (ADDABLE becomes the shop list; drop NGO seeds), `content/` (delete `campaign-card.tsx`; remove campaign editing from `content-client.tsx` and `page.tsx`), `customers/page.tsx`, `products/page.tsx`, `reviews/page.tsx`, `services/page.tsx`, `reach/page.tsx` (drop "not available for donation sites" guards), `settings-nav-logic.test.ts`
- Modify: `apps/storefront/lib/help-links.ts` (drop the NGO guide)
- Modify: `apps/storefront/app/(marketing)/start/onboarding-logic.ts`/test and `start-client.tsx`: remove the site-type step; `SITE_TYPES`/`SiteType`/`isSiteType` are deleted and the action always creates `type: 'shop'`
- Modify copy: `apps/storefront/app/(marketing)/page.tsx`, `_components/scenes.tsx`

**Interfaces:**
- Produces: `checklistSteps(input: ChecklistInput): ChecklistStep[]` (no `commerce` argument; `ChecklistInput` without `campaignCount`); `ChecklistStepId` without `'campaign'`.

- [ ] **Step 1:** Update `setup-checklist-logic.test.ts` to call `checklistSteps(input)` and assert the step ids equal `['product', 'payments', 'delivery', 'logo', 'share']` (today's shop list, unchanged). Update `onboarding-logic.test.ts` so the validator no longer asks for a type (`'Choose what you are building'` is never returned). Run both: FAIL.
- [ ] **Step 2:** Make the listed edits. Remove each `vertical.commerce ? A : B` by keeping `A`.
- [ ] **Step 3:** `npm run typecheck -w @mcloud/storefront`, `npm run lint -w @mcloud/storefront`, `npm test -w @mcloud/storefront`: PASS. `settings-access.test.ts` still passes untouched.
- [ ] **Step 4:** Commit `refactor(storefront): one kind of store in the dashboard and /start`.

### Task 5: @mcloud/merchant without donations

**Files:**
- Modify: `packages/merchant/src/order-rules.ts`/test: delete `isDonation`, `isCompletedDonation` and the `is_donation` field; `isSale` is `status === 'paid'`, `isUnderpaid` drops its donation clause
- Modify: `overview-series.ts`/test: drop `commerce` and `isCompletedDonation`; counts paid orders only
- Modify: `store-data.ts`: remove `total_raised`, `donation_count`, `raised_by_campaign` from the totals type and fallback, the `// ── Donations` block, and the shop/NGO comment
- Modify: `reach.ts`/`reach.test.ts`: drop the `type === 'ngo'` refusal and its test case
- Modify: `plans.ts`/test: the notice noun is always "orders"
- Modify tests: `new-store.test.ts`, `seed-pages.test.ts` (drop NGO cases)

**Interfaces:**
- Consumes: Tasks 1, 3, 4 removed every caller of the deleted functions.
- Produces: `isSale(o: Pick<OrderFacts, 'status'>): boolean`; `OrderFacts` without `is_donation`; `dailySeries(..., { days, now })` without `commerce` (keep the current function name).

- [ ] **Step 1:** Edit the tests first: `isSale({ status: 'paid' }) === true`, `isUnderpaid({ status: 'pending', payment_status: 'underpaid' }) === true`; remove NGO cases. Run `npm test -w @mcloud/merchant`: FAIL.
- [ ] **Step 2:** Make the listed edits.
- [ ] **Step 3:** `npx turbo run typecheck test --concurrency=1 --filter=@mcloud/merchant...` (the package and its dependents): PASS. `grep -rnE "isDonation|is_donation|raised|ngo" packages/merchant/src` prints nothing.
- [ ] **Step 4:** Commit `refactor(merchant): orders are always sales`.

### Task 6: @mcloud/verticals with one vertical

**Files:**
- Modify: `packages/verticals/src/index.ts`, `index.test.ts`, `nav.ts`, `nav.test.ts`, `packages/verticals/README.md`

**Interfaces:**
- Produces: `type VerticalId = 'shop'`; `Vertical` without `commerce`; `VERTICALS: Record<'shop', Vertical>`; `isVerticalId(type: string): type is 'shop'`; `getVertical(type)` unchanged in shape (always the shop); `sectionsFor(): NavSection[]` (no argument); the DONATIONS section deleted. The "no store/shop in nav labels" test is deleted (it existed only for NGO sites). Callers `settings-shell.tsx` and `settings-nav-logic.test.ts` update to `sectionsFor()` (drop its NGO case); `components/store/store-nav.tsx` stops reading `getVertical(store.type).commerce` (done in Task 3).

- [ ] **Step 1:** Tests: `assert.deepEqual(Object.keys(VERTICALS), ['shop'])`; `assert.equal(isVerticalId('ngo'), false)`; `assert.equal(getVertical('ngo').id, 'shop')` and `getVertical('events').id === 'shop'` (Review Focus 1); `assert.deepEqual(sectionsFor().map((s) => s.id), ['site', 'catalog', 'commerce', 'logistics', 'advanced'])`. Run `npm test -w @mcloud/verticals`: FAIL.
- [ ] **Step 2:** Make the edits; update the three callers.
- [ ] **Step 3:** `npx turbo run typecheck lint test --concurrency=1`: PASS across the repo.
- [ ] **Step 4:** Commit `refactor(verticals): shop is the only vertical`.

### Task 7: Migration: delete the two NGO stores, drop donation totals, constrain the type

**Files:**
- Create: `migrations/20261207_one_vertical.sql`
- Regenerate: `packages/db/src/database.types.ts` (`npm run sb-typegen -w @mcloud/web`, after applying)

The file, in one transaction:
1. Delete, for stores whose `slug in ('spiritbulb-foundation','kfs') and type = 'ngo'`, the rows that reference them. On 2026-12-07 these were: `orders` 1 (no items, payments, links, reviews, messages or analytics), `customers` 3, `store_members` 2, `store_integrations` 1, `store_themes` 1. Delete children of `orders` and `customers` (`order_items`, `payment_transactions`, `payment_links`, `whatsapp_messages`, `store_analytics`, `product_reviews`, `whatsapp_conversations`, `wishlists`) by the same store filter first, then `orders`, `customers`, then every table with a foreign key to `stores` (list them from `pg_constraint` with `confrelid = 'public.stores'::regclass`; all are `NO ACTION` except `reach_vendors`, which is `SET NULL`), then `stores`. Any row the file missed makes a foreign key fail and rolls everything back: that is the guard.
2. `create or replace function public.store_overview_totals(...)` copied from `migrations/20261204_paid_revenue.sql`, minus the `total_raised`, `donation_count` and `raised_by_campaign` keys; keep the `revoke`/`grant` lines.
3. `alter table stores alter column type set default 'shop';` then `alter table stores drop constraint if exists stores_type_shop;` and `alter table stores add constraint stores_type_shop check (type = 'shop');`.

- [ ] **Step 1:** Write the file.
- [ ] **Step 2: Dry run (ask the user first; it runs against the live database).** `begin;` + the file + `select count(*) from stores where slug in ('spiritbulb-foundation','kfs');` (expect 0) + `select count(*) from stores;` (expect 50) + `select store_overview_totals(<any shop id>, now() - interval '7 days') ? 'total_raised';` (expect false) + `rollback;`. Run the file's body twice inside the same rolled-back transaction to check it is idempotent (Review Focus 4).
- [ ] **Step 3:** Commit `feat(db): remove the NGO stores and allow only shops` with the file. Do not apply yet.
- [ ] **Step 4 (after the code from Tasks 1-6 is deployed to production, with the user's go-ahead):** `npm run db:migrate`; `npm run db:status` shows nothing pending; compare `pg_get_functiondef('public.store_overview_totals'::regproc)` with the file; regenerate `database.types.ts` and commit `chore(db): regenerate types`.

### Task 8: Words, docs and the final check

**Files:**
- Modify: `AGENTS.md` ("Kenyan merchants and NGOs" → merchants; the `packages/verticals` row says one vertical, `shop`), `docs/architecture.md`, `docs/payments.md` (donation flow), `docs/reach.md` (the "donation-style stores" line), `docs/ROADMAP.md` (L4's `events` vertical item: mark dropped), `FEATURES.md`
- Do not edit: `apps/web/CHANGELOG.md`, `docs/code-reviews/*`, `docs/test-runs/*`, `docs/superpowers/*` (history)

- [ ] **Step 1:** Edit the docs.
- [ ] **Step 2:** `grep -rniE "\bngo\b|donation|isDonation|campaign|\.commerce|'events'" apps packages AGENTS.md FEATURES.md docs --include=*.ts --include=*.tsx --include=*.liquid --include=*.md --include=*.mdx | grep -vE "node_modules|\.next|CHANGELOG|code-reviews|test-runs|superpowers|utm_campaign|database\.types"` prints nothing.
- [ ] **Step 3:** `npx turbo run typecheck lint test --concurrency=1` and `NODE_ENV=production npx turbo run build --concurrency=1`: PASS.
- [ ] **Step 4:** With the storefront running (`/run-mcloud`), `/store/kfs` and `/store/spiritbulb-foundation` return 404 after the migration is applied, a shop's home renders its hero button to `#products`, and `POST /api/store/<shop>/donate` returns 404 (Review Focus 5).
- [ ] **Step 5:** Commit `docs: one kind of store`.
