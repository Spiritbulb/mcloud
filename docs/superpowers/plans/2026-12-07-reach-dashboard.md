# Store dashboard becomes Reach: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The store dashboard (`apps/storefront`, `/org/[orgSlug]/[storeSlug]/settings`) looks and reads as Reach: Market day theme, Reach header, the app's nav groups, a new Home and a Look page.

**Architecture:** A `reach-theme.css` loaded after the copied `globals.css` overrides the kit's tokens for the `(merchant)` route group only. `AppShell` gains a `logo` slot; links out to apps/web go through one helper. A small token-driven Reach kit (`packages/ui/src/kit/reach/`) carries Home and Look. Home's copy is pure (`home-logic.ts`); its data is `getStoreOverview` plus a store-scoped read of the store's Reach payouts.

**Tech Stack:** Next 16 App Router, React 19, Tailwind 4, TypeScript 6, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-07-reach-dashboard-design.md`

## Global Constraints

- Nothing changes on apps/web (org hub, billing, wallet, admin) or on public store pages (`app/(storefront)`). `AppShell` defaults stay exactly as today.
- `globals.css` stays a byte-for-byte copy of web's; every Reach difference lives in `reach-theme.css`.
- Light palette: background `#fbf6ec`, sidebar `#f3ead8`, card `#ffffff` with border `#ecdfc5`, text `#1f2a1f`, secondary text `#5b5a4c`, primary/brand `#1f5a3a` (white text), highlight `#e8a317`, soft fill `#ffe3a3` (text `#3b2a00`). Cards ~16px radius, rows ~12px, buttons pill.
- Font: Nunito (`next/font/google`) as the dashboard sans; Geist Mono kept.
- Every text/background token pair meets WCAG AA (4.5:1 body, 3:1 large), proven by a test, in light and dark.
- Copy: friendly and plain. "Habari, {first name} 👋" (or "Karibu" before the first order). Never a row of zeros.
- Settings pages don't gate themselves (layout does); no DB reads from the browser; packages never import apps.
- Reach sales are read only, store-scoped (through the store's own `reach_vendors` row), only `amount_kes`/`status`/`order_id` and the order's `created_at`; stores never listed skip the query. The web never changes a Reach order.
- Route ids unchanged (`brand` keeps its URL, labelled Look): no redirects.
- CI: `npx turbo run typecheck lint test --concurrency=1`; lint 0 errors, no new warnings. Build: `NODE_ENV=production npx turbo run build --concurrency=1`.

## Review Focus

1. **A store whose currency is not KES with Reach sales**: the week sentence states Reach separately ("and KES 900 through Reach"), never adds KES to another currency. Test in Task 6.
2. **A seller who sold only through Reach this week (own site: 0)**: Home must say they sold, never "no sales yet"; the first-order banner fires for a first Reach sale. Tests in Task 6.
3. **Reach payout rows in `pending` (shopper never paid)**: not a sale and not "to deliver"; `held` counts as sold and to deliver; `released`/`paid_out` as sold only. Test in Task 5.
4. **Dialogs, menus and selects in dark mode**: Radix portals render under `<body>`, so they must get Reach tokens (tokens on `:root`/`.dark`, not on a wrapper). Checked by a test on the stylesheet's selectors in Task 1 and by a dark screenshot of a dialog in Task 9.
5. **A store never listed on Reach, or with no `reach_vendors` row**: no Reach query, no Reach wording on Home, no Reach to-do. Tests in Tasks 5 and 6.

---

### Task 1: Market day theme

**Files:**
- Create: `apps/storefront/app/(merchant)/reach-theme.css`, `apps/storefront/lib/contrast.ts`, `apps/storefront/lib/contrast.test.ts`, `apps/storefront/app/(merchant)/reach-theme.test.ts`
- Modify: `apps/storefront/app/(merchant)/layout.tsx`, `AGENTS.md` (globals.css trap)

**Interfaces:**
- Produces: `contrastRatio(a: [number, number, number], b: [number, number, number]): number` (WCAG 2.x relative luminance), `parseTokens(css: string, selector: ':root' | '.dark'): Record<string, [number, number, number]>` (reads `--name: r g b;` triplets from that block).

- [ ] **Step 1: Write the failing tests.** `contrast.test.ts`: `contrastRatio([0,0,0],[255,255,255])` ≈ 21 (to 2 dp); `contrastRatio([255,255,255],[255,255,255])` = 1; symmetric; `parseTokens(':root{--a: 1 2 3;} .dark{--a: 4 5 6;}', '.dark')` → `{ a: [4,5,6] }`. `reach-theme.test.ts`: reads `reach-theme.css` and `globals.css`; for both `:root` and `.dark`, every pair in `PAIRS` has ratio ≥ 4.5 where `PAIRS = [foreground/background, foreground/card, card-foreground/card, popover-foreground/popover, muted-foreground/background, muted-foreground/card, primary-foreground/primary, brand-foreground/brand, secondary-foreground/secondary, accent-foreground/accent, brand-container-foreground/brand-container, sidebar-foreground/sidebar, destructive-foreground/destructive, foreground/muted]` (a token missing from reach-theme falls back to globals'); the light `--background` is `251 246 236` and `--primary` `31 90 58`; the stylesheet's only top-level token selectors are `:root` and `.dark` (no wrapper class, Review Focus 4).
- [ ] **Step 2: Run them.** `cd apps/storefront && node --import ../../scripts/ts-resolve.mjs lib/contrast.test.ts` and the theme test. Expected: FAIL (modules/file missing).
- [ ] **Step 3: Implement** `lib/contrast.ts`, then `reach-theme.css`: `:root` and `.dark` blocks overriding every colour token in globals' `:root`/`.dark` (incl. `--sidebar*`, `--brand*`, `--nav-*`, `--ring`, `--input`, `--border`, `--store-avatar-*`), `--radius: 1rem`, `--font-sans: var(--font-nunito), system-ui, sans-serif`; `body { font-family: var(--font-nunito), system-ui, sans-serif; }`; pill buttons via the kit's button radius class if the kit exposes one, otherwise leave buttons at `--radius` and ledger it. Dark palette: deep green-black surfaces (e.g. background `#101712`), marigold accent, green primary actions, chosen so the test passes. Layout: import `./reach-theme.css` after `./globals.css`; load `Nunito({ variable: '--font-nunito', subsets: ['latin'] })` instead of Geist sans; `metadata.title` `'Reach'`; `themeColor` light `#fbf6ec`, dark the new dark background; icon `/brand/reach.png`.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5:** AGENTS.md Known traps: the `globals.css` line adds "Reach differences for the dashboard live only in `reach-theme.css`, loaded after it."
- [ ] **Step 6: Commit** `feat(storefront): the store dashboard wears Reach's Market day look`.

### Task 2: Reach header and links out

**Files:**
- Create: `apps/storefront/lib/reach-links.ts`, `apps/storefront/lib/reach-links.test.ts`, `apps/storefront/components/reach-logo.tsx`, `apps/storefront/public/brand/reach-lotus.svg`
- Modify: `packages/ui/src/kit/app-shell.tsx`, `settings/settings-shell.tsx`, `settings/settings-header.tsx`

**Interfaces:**
- Produces: `AppShell` prop `logo?: ReactNode` (default `<ThemedLogo className="h-5 w-auto" />`). `reachLinks(orgSlug: string): { org: string; allStores: string; billing: string; docs: string; changelog: string; status: string; support: string; contact: string; signIn: string; signOut: string }`, all built with `webUrl()` or today's absolute URLs (same targets as today).

- [ ] **Step 1: Failing test** `reach-links.test.ts`: `reachLinks('acme').billing === webUrl('/org/acme/billing')`, `.org === webUrl('/org/acme')`, `.allStores === webUrl('/org/acme/stores')`, `.signOut === webUrl('/auth/logout')`, `.docs === 'https://mcloud.co.ke/docs'`; run, expect FAIL.
- [ ] **Step 2: Implement** `reachLinks`; run, PASS.
- [ ] **Step 3:** `reach-lotus.svg`: generated once from `/home/b/reach/src/ui/lotus-paths.json` (same viewBox `-10 255 1520 990`, outer paths then inner at opacity .42), every petal recoloured: outer `#e8a317`, inner `#1f5a3a` (our call: one mark in Reach colours). `ReachLogo` renders that `<img>` (h-5) plus the word "Reach" in `font-extrabold text-foreground`. Add `logo` to `AppShell`/`SidebarProps`; settings-shell passes `<ReachLogo />` and takes every web link from `reachLinks` (logo `brandHref`, org crumb, "All stores", account menu Billing/Contact/Support, sign-out, error screen sign-in/out); settings-header's help links come from it with labels free of "MCloud".
- [ ] **Step 4:** `grep -rn "MCloud\|Menengai" "apps/storefront/app/(merchant)"` shows no user-visible label; `npx turbo run typecheck --filter=@mcloud/storefront --filter=@mcloud/web --filter=@mcloud/ui`. Expected: clean, both pass (web passes no `logo`, unchanged).
- [ ] **Step 5: Commit** `feat(storefront): Reach header, with links to the org kept in one place`.

### Task 3: Nav groups

**Files:**
- Modify: `packages/verticals/src/nav.ts`, `packages/verticals/src/nav.test.ts`, `settings/settings-nav-logic.ts`, `settings/settings-nav-logic.test.ts`, `settings/settings-shell.tsx`, `settings/editor/editor-client.tsx` (hint), `settings/brand/page.tsx` (metadata title)

**Interfaces:**
- Produces: `NavTab.external?: 'storefront' | 'billing'`. `settingsSections(groups, orgSlug, storeSlug, plan, out: { storefront: string; billing: string })`: an external tab's `href` is `out[tab.external]` and the item has `external: true`, no badge. `ALL_TAB_IDS` gains `'visit'`.

- [ ] **Step 1: Failing tests.** `nav.test.ts`: section ids `['top','sell','storefront','reach','team','settings','bottom']`; labels `[undefined-or-'', 'Sell', 'Your storefront', 'Selling on Reach', 'Team and numbers', 'Settings', '']` (top/bottom unlabelled); tab ids in order: top `['home']` (label `Home`); sell `['orders','products','services','customers','reviews','logistics','tracking']`; storefront `['brand','editor','blog','domain','visit']` with `brand` labelled `Look` and `visit` `external: 'storefront'`, label `Visit storefront`; reach `['reach']` labelled `Reach`; team `['analytics','members']`; settings `['general','integrations']`; bottom `['billing']` `external: 'billing'`. Plan badges unchanged (`customers`, `blog`, `domain`, `members` at Hobby; `logistics`, `tracking` Beta). `settings-nav-logic.test.ts`: the existing round-trip test skips external items; new test: `visit` → `{ href: out.storefront, external: true, badge: undefined }`, `billing` → `out.billing`. Run; FAIL.
- [ ] **Step 2: Implement.** settings-shell passes `{ storefront: storefrontUrl(store.slug, store.custom_domain), billing: reachLinks(orgSlug).billing }`. Editor's dark-colours hint says "(Look)" instead of "(Brand settings)". Brand page `metadata.title` `'Look'`.
- [ ] **Step 3: Run** both tests and `npx turbo run typecheck test --filter=@mcloud/verticals --filter=@mcloud/storefront --concurrency=1`. Expected: PASS.
- [ ] **Step 4: Commit** `feat(storefront): the dashboard nav uses the Reach app's groups`.

### Task 4: Reach kit components

**Files:**
- Create: `packages/ui/src/kit/reach/section.tsx`, `row.tsx`, `sentence.tsx`, `segmented-control.tsx`, `sentence-logic.ts`, `sentence-logic.test.ts`, `segmented-logic.ts`, `segmented-logic.test.ts`
- Modify: `packages/ui/package.json` exports only if `./kit/*` does not already cover `kit/reach/*`.

**Interfaces:**
- Produces:
  - `Section({ caption?: string; action?: ReactNode; children })`: caption above a rounded (`rounded-2xl`) bordered card group; children separated by dividers.
  - `Row({ icon?: string; tone?: 'default' | 'highlight' | 'done'; title: ReactNode; subtitle?: ReactNode; value?: ReactNode; href?: string; external?: boolean; onClick?: () => void })`: link when `href`, button when `onClick`, plain otherwise; chevron when interactive.
  - `Sentence({ parts: SentencePart[] })` with `type SentencePart = string | { text: string; href: string }`.
  - `SegmentedControl<T extends string>({ label: string; options: { value: T; label: string }[]; value: T; onChange(v: T) })`, `role="radiogroup"`, arrow keys move.
  - `nextSegment(count: number, index: number, key: string): number | null` (ArrowRight/ArrowDown +1, ArrowLeft/ArrowUp −1, wraps; Home 0; End last; other keys null). `joinParts(parts: SentencePart[]): string` (plain text, for aria and tests).

- [ ] **Step 1: Failing tests** for `nextSegment` (`(3,2,'ArrowRight')→0`, `(3,0,'ArrowLeft')→2`, `(3,1,'End')→2`, `(3,1,'a')→null`) and `joinParts(['You sold ', {text:'KES 1,450', href:'/o'}, '.'])→'You sold KES 1,450.'`. Run; FAIL.
- [ ] **Step 2: Implement** logic and components, token classes only (no hex), no app imports. Run tests; PASS. `npx turbo run typecheck lint --filter=@mcloud/ui`.
- [ ] **Step 3: Commit** `feat(ui): Reach kit: Section, Row, Sentence, SegmentedControl`.

### Task 5: Home data

**Files:**
- Create: `packages/merchant/src/reach-sales.ts`, `packages/merchant/src/reach-sales.test.ts`, `packages/merchant/src/week-sales.ts`, `packages/merchant/src/week-sales.test.ts`
- Modify: `packages/merchant/src/store-data.ts` (`loadStoreOverview`), `packages/merchant/package.json` exports if needed.

**Interfaces:**
- Produces:
  - `type PayoutRow = { amount_kes: number; status: string; order_created_at: string | null }`.
  - `summarizeReachPayouts(rows: PayoutRow[], now: Date): ReachSummary` with `type ReachSummary = { weekKes: number; weekOrders: number; toDeliver: number; everSold: number }`. Sold = status `held | released | paid_out`; `toDeliver` = `held` (any date); week = `order_created_at` within the last 7×24h.
  - `loadReachSummary(db, storeId, now): Promise<ReachHome | null>` with `type ReachHome = ReachSummary & { listed: boolean; approvalStatus: string; payoutPhoneSet: boolean; areaName: string | null }`; null when the store has no `reach_vendors` row or it has never been listed (`listed` false and `listed_at` null). Reads `reach_vendors` by `store_id`, then `reach_vendor_payouts.select('amount_kes, status, order:orders(created_at)').eq('vendor_id', vendor.id).in('status', ['held','released','paid_out'])`, then the area name if `area_id`.
  - `weekSales(orders: { total: number; status: string; created_at: string }[], now: Date): { total: number; orders: number }`: paid (`isSale`) orders in the last 7×24h.
  - `getStoreOverview` data gains `week: { sales: number; orders: number; views: number }` (views = the 7-day `events.view` already loaded), `to_deliver: number` (count of the store's orders with `status = 'paid'` and `fulfillment_status` not `fulfilled`, a head count), `reach: ReachHome | null`, `first_name: string | null` is **not** added here (the page has the session).

- [ ] **Step 1: Failing tests.** `reach-sales.test.ts`: rows `[{500,'held',today},{400,'released',today},{900,'paid_out',10 days ago},{700,'pending',today}]` → `{ weekKes: 900, weekOrders: 2, toDeliver: 1, everSold: 3 }` (Review Focus 3); `[]` → zeros; a row with `order_created_at: null` counts toward `everSold`, not the week. `loadReachSummary` with a fake `db` whose `reach_vendors` lookup returns null → `null` and no payouts query is made (record calls; Review Focus 5); with `{ listed:false, listed_at:null }` → `null`. `week-sales.test.ts`: paid 2 days ago counts, paid 8 days ago doesn't, pending today doesn't. Run; FAIL.
- [ ] **Step 2: Implement**, adding the `to_deliver` count and `loadReachSummary(supabase, storeId, now)` to the existing `Promise.all`, and `week` from `trendOrders` (already 15 days) and `totals.events.view`. Run; PASS. `npx turbo run typecheck test --filter=...@mcloud/merchant --concurrency=1`.
- [ ] **Step 3: Commit** `feat(merchant): the Overview knows this week's sales, what's left to deliver and Reach sales`.

### Task 6: Home copy

**Files:**
- Create: `settings/home-logic.ts`, `settings/home-logic.test.ts`

**Interfaces:**
- Consumes: `ReachHome` (Task 5), `SentencePart` (Task 4), `ChecklistStep` from `setup-checklist-logic.ts`, `monthlyOrderMessage`/`OrderNudge` from `@mcloud/merchant/plans`.
- Produces:
  - `greeting(firstName: string | null, hasSold: boolean): string` → `'Habari, Wanjiru 👋'` / `'Karibu, Wanjiru 👋'`, no name → `'Habari 👋'` / `'Karibu 👋'`.
  - `weekSentence(input: { currency: string; ownSales: number; ownOrders: number; views: number; reachKes: number; reachOrders: number; links: { orders: string; analytics: string; reach: string } }): SentencePart[]`.
  - `firstOrderBanner(input: { ownPaidEver: number; reachEver: number; seen: boolean; reachFirst: boolean }): { title: string; body: string; reach: boolean } | null`.
  - `todoRows(input: { toDeliver: number; reachToDeliver: number; nudge: OrderNudge | null; plan: Plan; reach: ReachHome | null; links: {...} }): HomeRow[]` with `type HomeRow = { id: string; icon: string; title: string; href: string; external?: boolean; tone?: 'highlight' }`.
  - `hasSold(own: number, reachEver: number): boolean`.

- [ ] **Step 1: Failing tests**, exact copy:
  - KES store, own 1,450 from 1 order, 38 views, no Reach → `joinParts` = `'This week 38 people visited your shop and you sold KES 1,450 from 1 order.'`; `38 people` links to analytics, `KES 1,450` to orders.
  - KES store, own 1,450 (1 order) + Reach 900 (1 order) → `'This week 38 people visited your shop and you sold KES 2,350, KES 900 of it through Reach.'`
  - USD store, own USD 20 + Reach KES 900 → `'... and you sold USD 20.00 from 1 order, and KES 900 through Reach.'` (formatting via the existing `formatCurrency`; Review Focus 1).
  - Own 0, Reach 900 → contains `'you sold KES 900 through Reach'`, never `'first order could come'` (Review Focus 2).
  - Nothing sold this week but sold before → `'This week 12 people visited your shop. No sales yet this week.'`
  - Never sold → `'Your shop is live. 12 people have looked so far. Share your link and your first order could come today.'` (views here = the 7-day count; ledger if the builder finds a better "so far" source).
  - No sentence ever contains `' 0 '` or `'KES 0'`.
  - `firstOrderBanner`: `seen` → null; first own sale → `{ title: 'Your first order is in! 🎉', reach: false }`; first sale via Reach only → `reach: true`, body says to open the Reach app.
  - `todoRows`: `toDeliver: 2` → `'Deliver 2 orders'` to Orders; `1` → `'Deliver 1 order'`; `reachToDeliver: 1` → `'Deliver 1 Reach order. Open the Reach app'`, `external: true`; nudge → `monthlyOrderMessage(nudge, plan)` row to billing; Reach `approvalStatus: 'rejected'` → `'Reach turned down your listing. See why'` to the Reach page; listed and `payoutPhoneSet: false` → `'Add the M-Pesa number Reach pays you on'`; `reach: null` → no Reach rows (Review Focus 5); all zero → `[]`.
  Run; FAIL.
- [ ] **Step 2: Implement**; run; PASS.
- [ ] **Step 3: Commit** `feat(storefront): Home's words, from what the shop did this week`.

### Task 7: Home page

**Files:**
- Modify: `settings/page.tsx`, `settings/settings-home-client.tsx` (rewrite), `settings/overview-logic.ts` (+test: delete what nothing uses afterwards), `settings/setup-checklist.tsx` (render as Reach `Section`/`Row`s)
- Delete: `settings/trend-panel.tsx` and anything else only the old Overview used (verify with repo-wide grep and `tsc`; `@mcloud/merchant/overview-series` stays if the API route or tests still use it, else ledger)

**Interfaces:**
- Consumes: Tasks 4–6. `updateSetupChecklist(storeId, { first_order_seen: true })` (extend `parseChecklistState` with `first_order_seen?: boolean`, with a test in `setup-checklist-logic.test.ts`).

- [ ] **Step 1: Failing test** in `setup-checklist-logic.test.ts`: `parseChecklistState({ first_order_seen: true }).first_order_seen === true`, junk → `undefined`. Run; FAIL; implement; PASS.
- [ ] **Step 2:** `page.tsx` passes `firstName` (first word of `session.user.name`, else null); metadata title `'Home'`. The client renders, in order: greeting (h1) with the store name, town (`reach.areaName`, only when set), Live/Offline and a copy-link button under it; `Sentence`; first-order banner (marigold soft fill, a button that records `first_order_seen`); "To do" `Section` (hidden when empty); "Grow your shop" `Section` from the checklist (first before the first sale, last after; hideable as today, and the share row uses the same copy action). The order nudge appears only as a to-do row. Theme upgrade panel moves out (Task 8). Error and loading states as today (`LoadError`, skeleton), no stat boxes.
- [ ] **Step 3:** `npx turbo run typecheck lint test --filter=@mcloud/storefront --concurrency=1`. Expected: PASS, no new warnings.
- [ ] **Step 4: Commit** `feat(storefront): a Home that says what happened and what to do next`.

### Task 8: Look page and the Editor switch

**Files:**
- Modify: `settings/brand/brand-settings-page.tsx`, `settings/brand/brand-logic.ts` (+test), `settings/brand/page.tsx`, `settings/editor/editor-client.tsx`, `settings/theme-upgrade-panel.tsx` (now rendered on Look)

**Interfaces:**
- Produces: `themeSets(theme): { light: Swatch[]; dark: Swatch[] }` (light: primary, secondary, accent, background; dark: `dark_primary_color`, `dark_secondary_color`, `dark_accent_color`, `dark_background_color`, each falling back to the theme's documented dark default, then to the light value), and `visitorsSee(mode: ColorMode): 'light' | 'dark' | 'device'`.

- [ ] **Step 1: Failing tests** in `brand-logic.test.ts`: `themeSets` with only light colours → dark swatches are the defaults, never `undefined`; with `dark_primary_color: '#123456'` → dark Primary `#123456`; bad hex falls back. `visitorsSee('auto') === 'device'`. Run; FAIL; implement; PASS.
- [ ] **Step 2:** Look page (page header "Look"): Logo, logo size, Icon as today; "Colour mode" `Section` with `SegmentedControl` (`Auto`/`Light`/`Dark`) and a two-card preview (light set, dark set) highlighting the one visitors will see ("Visitors see whichever their device uses" for Auto); "Colours and fonts" summary with "Edit in Editor"; `ThemeUpgradePanel` (page.tsx resolves `themeId` as Home did). The brand page selects the `dark_*` columns too.
- [ ] **Step 3:** Editor: the same `SegmentedControl` above the colour groups, dispatching `{ type: 'setting', key: 'colorMode', value }` and initialised with `colorModeFrom(doc.settings)`; it saves with the rest. If the preview does not follow the draft before saving, say so in the control's hint ("The preview switches after you save") and ledger it.
- [ ] **Step 4:** `npx turbo run typecheck lint test --filter=@mcloud/storefront --concurrency=1`. PASS.
- [ ] **Step 5: Commit** `feat(storefront): one Look page for logo, colour mode and colours`.

### Task 9: Docs and whole-app checks

**Files:**
- Modify: `docs/architecture.md` (dashboard is Reach-branded; `reach-theme.css`; Reach kit), `FEATURES.md` (store dashboard entry), `docs/CLEANUP.md` (old Overview pieces removed, if listed)

- [ ] **Step 1:** Docs as listed. Commit `docs: the store dashboard is Reach`.
- [ ] **Step 2:** `npx turbo run typecheck lint test --concurrency=1` then `NODE_ENV=production npx turbo run build --concurrency=1`. Expected: all pass.
- [ ] **Step 3:** With the `run-mcloud` skill (dev server alone, nothing else running): screenshots of Home (a store with sales and a new store), Look, Editor, a dialog (e.g. delete a product) in light and dark, and apps/web `/org/<slug>` to confirm it is unchanged. Check: no MCloud mark on the dashboard; no zeros on Home; dialogs in Reach colours in dark.
