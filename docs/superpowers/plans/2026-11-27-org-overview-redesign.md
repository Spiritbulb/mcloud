# Org Overview Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn `/org/[orgSlug]` from an inventory page into one that first answers "do I need to top up or renew?" and "do any orders need me?", then shows 30-day sales and per-store activity.

**Architecture:** The server page loads data with parallel Supabase queries; every rule (order states, renewal shortfall, wallet runway, sales vs donations) lives in pure, tested functions; a presentational view renders one `OverviewData` object and is previewable with fixtures at `/dev-ui/org-overview`. The order-state rules are shared with the storefront Orders page through `@mcloud/merchant`, which gains matching filters reachable by `?filter=`.

**Tech Stack:** Next 16 App Router (server components), React 19, Supabase (service-role client), `@mcloud/ui/kit`, `node:test` + `assert/strict`.

**Spec:** `docs/superpowers/specs/2026-11-26-org-overview-redesign-design.md` (read it first; this plan does not repeat its reasoning).

## Global Constraints

- Branch `feat/org-overview`. Commit messages `type(scope): summary`. No Co-Authored-By / "Generated with" lines.
- Tests are `*.test.ts` with `node:test` and `node:assert/strict`, imports with explicit `.ts` extension (see `apps/web/app/admin/dashboard-logic.test.ts`). Run one file from its workspace dir: `node --import ../../scripts/ts-resolve.mjs <file>` (adjust `../` depth to reach repo root `scripts/`).
- Match each file's style: web org pages and `@mcloud/ui/kit` use 4-space indent and no semicolons; `packages/merchant` and `apps/web/lib` use 2-space, no semicolons.
- `packages/*` never import from `apps/*`; web never imports from storefront.
- `createClient()` is service-role: every query is scoped to the org's id or the org's own store ids, after the existing session + `org_members` check.
- Decide plans only with `getStorePlans` / `resolvePlan` / `effectiveSubscription`; never read `stores.is_pro`.
- Plan prices: `PLAN_PRICE_KES` (`hobby` 795, `pro` 2795). Low-balance fallback threshold: **KES 750**.
- Windows: renewal **7 days**; server runway warning **< 7 days**; payments to confirm **1 h ≤ age ≤ 48 h**; underpaid **≤ 30 days**; orders query **60 days**, capped at **10 000** rows with the cap flagged.
- Members (`role = 'member'`) never see or load wallet, subscription or server-billing data.
- Machine has 7 GB RAM: run turbo with `--concurrency=1`; build with `NODE_ENV=production`.
- Before done: `npx turbo run typecheck lint test --concurrency=1` (0 lint errors, no new warnings in touched files).

## Review Focus

1. **A store renewed early** (two active paid rows, the later one starting at the first's `period_end`) must not get a "Renew" item. → test in Task 3.
2. **An admin-granted plan** (active row, `period_end` null) alongside an expiring row must never be listed. → test in Task 3.
3. **A donation order** with `status = 'paid'`, `fulfillment_status = 'unfulfilled'` must not appear in "to fulfil", "to confirm", "underpaid" or sales. → tests in Tasks 1 and 4.
4. **A query failure** (orders or wallet) must never produce "All clear". → test in Task 3 (`complete: false`) and view behaviour in Task 6.
5. **Multi-currency org** (a USD store beside KES stores): sales totals per currency, never summed across; store rows show their own currency. → test in Task 4.

---

### Task 1: Shared order rules in `@mcloud/merchant`

**Files:**
- Create: `packages/merchant/src/order-rules.ts`
- Test: `packages/merchant/src/order-rules.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type OrderFacts = {
    status: string
    fulfillment_status: string | null
    is_donation: string | boolean | null   // from metadata->>isDonation ('true') or a boolean
    payment_status: string | null          // from metadata->>payment_status
    created_at: string | null
  }
  export const CONFIRM_MIN_AGE_MS = 3_600_000
  export const CONFIRM_MAX_AGE_MS = 48 * 3_600_000
  export function isDonation(o: Pick<OrderFacts, 'is_donation'>): boolean
  export function isCompletedDonation(o: Pick<OrderFacts, 'is_donation' | 'payment_status'>): boolean
  export function isSale(o: Pick<OrderFacts, 'status' | 'is_donation'>): boolean
  export function isToFulfil(o: Pick<OrderFacts, 'status' | 'fulfillment_status' | 'is_donation'>): boolean
  export function isUnderpaid(o: Pick<OrderFacts, 'status' | 'payment_status' | 'is_donation'>): boolean
  export function isToConfirm(o: OrderFacts, now: number): boolean
  ```

- [ ] **Step 1: Write the failing tests** (`order-rules.test.ts`), one `test()` each:
  - `isDonation` true for `'true'` and `true`; false for `null`, `'false'`, `false`.
  - `isCompletedDonation` true only for donation + `payment_status 'completed'`.
  - `isSale`: `status 'paid'` non-donation → true; paid donation → false; `'pending'`, `'refunded'`, `'cancelled'` → false.
  - `isToFulfil`: paid + `unfulfilled` → true; paid + `partially_fulfilled` → true; paid + `null` → true; paid + `fulfilled` → false; pending + unfulfilled → false; **paid donation + unfulfilled → false**.
  - `isUnderpaid`: `status 'pending'` + `payment_status 'underpaid'` → true; same as donation → false; `status 'paid'` + `'underpaid'` → false.
  - `isToConfirm` with `NOW = Date.parse('2026-11-27T12:00:00Z')`: pending, `payment_status` each of `'pending'`, `'submitted'`, `'failed'`, `null`, age 2 h → true; age 59 min → false; age exactly 48 h → true; age 48 h + 1 min → false; `payment_status 'underpaid'` → false; `'completed'` → false; donation → false; `status 'paid'` → false; `created_at null` → false.

- [ ] **Step 2: Run to verify it fails**
  Run (from `packages/merchant`): `node --import ../../scripts/ts-resolve.mjs src/order-rules.test.ts`
  Expected: FAIL, cannot find module `./order-rules.ts`.

- [ ] **Step 3: Implement the functions** in `packages/merchant/src/order-rules.ts` with the signatures above. `isToConfirm` age is `now - Date.parse(created_at)`, inclusive at both bounds; `payment_status` allowed set is `null | 'pending' | 'submitted' | 'failed'`. Header comment: these mirror `store_overview_totals` (donations) and `apps/web/lib/palpluss-store-payments.ts` (payment states).

- [ ] **Step 4: Run to verify it passes** (same command). Expected: all tests pass.

- [ ] **Step 5: Commit**
  ```bash
  git add packages/merchant/src/order-rules.ts packages/merchant/src/order-rules.test.ts
  git commit -m "feat(merchant): shared order rules for fulfil, confirm, underpaid and donations"
  ```

---

### Task 2: Storefront Orders page — new filters and `?filter=`

**Files:**
- Modify: `apps/storefront/components/store/order-logic.ts` (`ORDER_FILTERS`, `filterOrders`, `OrderLike`)
- Modify: `apps/storefront/components/store/order-logic.test.ts` (exists; add tests)
- Modify: `apps/storefront/lib/admin/order-actions.ts:13-14` (`ORDER_COLUMNS`)
- Modify: `apps/storefront/components/store/order-settings.tsx` (initial filter prop, `statusLabel` for new ids)
- Modify: `apps/storefront/app/(merchant)/org/[orgSlug]/[storeSlug]/settings/orders/page.tsx`

**Interfaces:**
- Consumes: `isToFulfil`, `isToConfirm`, `isUnderpaid`, `OrderFacts` from `@mcloud/merchant/order-rules`.
- Produces:
  ```ts
  export const ORDER_FILTERS = ['all', 'to-fulfil', 'to-confirm', 'underpaid', 'pending', 'paid', 'fulfilled', 'cancelled'] as const
  export function parseOrderFilter(raw: string | string[] | undefined): OrderFilter   // unknown → 'all'
  export function filterOrders<T extends OrderLike>(orders: readonly T[], filter: string, now?: number): T[]
  ```
  URL contract used by Task 5: `<storeSettingsUrl(org, store, 'orders')>?filter=to-fulfil|to-confirm|underpaid`.

- [ ] **Step 1: Write failing tests** in `order-logic.test.ts`:
  - `parseOrderFilter('to-fulfil') === 'to-fulfil'`; `parseOrderFilter('bogus') === 'all'`; `parseOrderFilter(undefined) === 'all'`; `parseOrderFilter(['underpaid','x']) === 'underpaid'`.
  - `filterOrders(rows, 'to-fulfil')` returns only the paid non-donation unfulfilled row from a fixture that also has a paid donation, a fulfilled order and a pending order.
  - `filterOrders(rows, 'to-confirm', NOW)` returns the 2-hour-old failed-prompt order, not the 3-day-old one.
  - `filterOrders(rows, 'underpaid')` returns the `payment_status 'underpaid'` order.
  - Existing behaviour kept: `filterOrders(rows, 'paid')` still matches on `status` or `fulfillment_status` as before.
- [ ] **Step 2: Run to verify it fails** (from `apps/storefront`): `node --import ../../scripts/ts-resolve.mjs components/store/order-logic.test.ts` → FAIL (`parseOrderFilter` not exported).
- [ ] **Step 3: Implement.** Widen `OrderLike` to include `is_donation`, `payment_status`, `created_at` (all nullable). New filter ids delegate to the shared rules; `now` defaults to `Date.now()`. Add `is_donation:metadata->>isDonation, payment_status:metadata->>payment_status` to `ORDER_COLUMNS`. `OrderSettings` takes `initialFilter: OrderFilter` and seeds `useState` with it; labels: `to-fulfil` "To fulfil", `to-confirm` "To confirm", `underpaid` "Underpaid". `orders/page.tsx` adds `searchParams: Promise<{ filter?: string | string[] }>` and passes `parseOrderFilter((await searchParams).filter)`. (Settings pages are dynamic; the public-cache rule does not apply here.)
- [ ] **Step 4: Run tests + storefront typecheck**: the test command above passes; `npx turbo run typecheck --filter=@mcloud/storefront` succeeds.
- [ ] **Step 5: Commit**
  ```bash
  git add apps/storefront/components/store/order-logic.ts apps/storefront/components/store/order-logic.test.ts apps/storefront/lib/admin/order-actions.ts apps/storefront/components/store/order-settings.tsx "apps/storefront/app/(merchant)/org/[orgSlug]/[storeSlug]/settings/orders/page.tsx"
  git commit -m "feat(storefront): orders filters for to-fulfil, to-confirm and underpaid, linkable by ?filter="
  ```

---

### Task 3: "Needs you" logic

**Files:**
- Create: `apps/web/app/(merchant)/org/[orgSlug]/(org)/overview-logic.ts`
- Test: `apps/web/app/(merchant)/org/[orgSlug]/(org)/overview-logic.test.ts`
- Modify: `apps/web/lib/wallet-math.ts` (add `LOW_BALANCE_THRESHOLD_KES = 750`), `apps/web/components/wallet-balance.tsx:13` (import it instead of its local constant)

The spec places the threshold in `@mcloud/merchant`; only web uses it, so it goes in web's existing browser-safe `wallet-math.ts`.

**Interfaces:**
- Consumes: Task 1 rules; `effectiveSubscription`/`PLAN_PRICE_KES` from `@mcloud/merchant/plans`; `formatMoney` from `@/app/admin/dashboard-logic`.
- Produces:
  ```ts
  export type OverviewOrder = OrderFacts & { store_id: string; total: number | null; currency: string | null }
  export type OverviewStoreRef = { id: string; name: string; slug: string }
  export type ActiveSub = { store_id: string; plan: string | null; status: string; period_end: string | null }
  export type MoneyInput =
    | { status: 'hidden' }                     // member
    | { status: 'error' }
    | { status: 'ok'; balanceCents: number; subs: ActiveSub[]; hourlyRatesCents: number[] }  // rates of billable servers only
  export type NeedsYouKind = 'renew' | 'runway' | 'low-balance' | 'fulfil' | 'confirm' | 'underpaid'
  export type NeedsYouItem = { id: string; kind: NeedsYouKind; icon: string; title: string; detail: string; href: string; action?: string }
  export type NeedsYouInput = {
    orgSlug: string
    stores: OverviewStoreRef[]
    orders: OverviewOrder[] | null           // null = query failed
    money: MoneyInput
    orderHref: (storeSlug: string, filter: 'to-fulfil' | 'to-confirm' | 'underpaid') => string
  }
  export function coverageEnd(subs: ActiveSub[], now: number): { end: number; plan: 'hobby' | 'pro' } | 'open-ended' | null
  export function walletRunwayDays(balanceCents: number, hourlyRatesCents: number[]): number | null  // null when no rates
  export function needsYou(input: NeedsYouInput, now: number): { items: NeedsYouItem[]; complete: boolean }
  ```

Rules the tests pin (spec §Needs you):
- `coverageEnd`: among `status 'active'` rows not past `period_end` with plan hobby/pro: any with `period_end null` → `'open-ended'`; else the latest `period_end`, with that row's plan; none → `null`.
- Renewal item per store when coverage end is within 7 days of `now`: `kind 'renew'`, title `Renew ${store}'s ${Plan}` (Plan = "Hobby"/"Pro"), detail `Expires in ${n} day${n===1?'':'s'}` where `n = Math.max(1, Math.ceil((end-now)/86_400_000))`; if `balanceCents/100 < price`, detail appends ` · top up ${formatMoney(price - balance, 'KES')} first` and `action 'Top up'`, else `action 'Renew'`. href `/org/${orgSlug}/billing`. Sorted soonest first.
- Runway item when rates non-empty and runway < 7: title `Wallet covers about ${floor(days)} days of servers` (`less than a day` when < 1), `action 'Top up'`, href billing.
- Low-balance item only when there is no renew and no runway item and balance < 750 KES: title `Wallet is low (${formatMoney(balanceKes,'KES')})`, `action 'Top up'`.
- Order items, one per store with count > 0: fulfil (`${n} to fulfil`), confirm (`${n} payment(s) to confirm`, detail `${store} · oldest waiting ${h} h`), underpaid (`${n} underpaid`, only orders ≤ 30 days old). Order: all fulfil (count desc), then confirm, then underpaid. href via `orderHref`.
- `complete` is false when `orders === null` or `money.status === 'error'`.
- Final order: renew → runway → low-balance → fulfil → confirm → underpaid.

- [ ] **Step 1: Write failing tests**, `NOW = Date.parse('2026-11-27T12:00:00Z')`, including:
  - `coverageEnd`: renewed early (rows ending NOW+3d and NOW+33d) → end NOW+33d; admin grant + expiring row → `'open-ended'`; only expired rows → `null`; pending row ignored.
  - renewal with balance 200 cents and Pro expiring in 3 days → one item, title `Renew spiritb's Pro`, detail `Expires in 3 days · top up KES 2,793 first`, action `Top up`.
  - renewal with balance 300 000 cents → action `Renew`, no "top up" text.
  - **store renewed early → no renew item** (Review Focus 1); **admin-granted store → no renew item** (Review Focus 2).
  - runway: balance 10 000 cents, rates [100, 50] → `walletRunwayDays` ≈ 2.78 and title `Wallet covers about 2 days of servers`; rates [] → `null`, no runway item.
  - low-balance fallback: balance 200 cents, no subs, no rates → one `low-balance` item; with a renew item present → no low-balance item.
  - `money: { status: 'hidden' }` → no money items, `complete` true.
  - orders: two stores, fixture with to-fulfil ×3 at store A, ×1 at B, one 3 h-old failed prompt at A, one underpaid 40 days old at B → items `['fulfil:A','fulfil:B','confirm:A']` (the 40-day underpaid excluded), confirm detail `Munch Hub · oldest waiting 3 h`.
  - **paid donation unfulfilled → no fulfil item** (Review Focus 3).
  - **`orders: null` → `complete === false`**; **`money: {status:'error'}` → `complete === false`** (Review Focus 4).
- [ ] **Step 2: Run to verify it fails** (from `apps/web`): `node --import ../../scripts/ts-resolve.mjs "app/(merchant)/org/[orgSlug]/(org)/overview-logic.test.ts"` → FAIL, module not found. (Pass the path as an argument to node, not to `node --test`, because of the brackets.)
- [ ] **Step 3: Implement** the signatures above in `overview-logic.ts`; add `LOW_BALANCE_THRESHOLD_KES` to `wallet-math.ts` and import it in `wallet-balance.tsx`.
- [ ] **Step 4: Run to verify it passes**, then `node --import ../../scripts/ts-resolve.mjs lib/wallet-math.test.ts` still passes.
- [ ] **Step 5: Commit**
  ```bash
  git add "apps/web/app/(merchant)/org/[orgSlug]/(org)/overview-logic.ts" "apps/web/app/(merchant)/org/[orgSlug]/(org)/overview-logic.test.ts" apps/web/lib/wallet-math.ts apps/web/components/wallet-balance.tsx
  git commit -m "feat(org): needs-you rules for renewals, wallet runway and orders"
  ```

---

### Task 4: Sales and store-activity logic

**Files:**
- Modify: `apps/web/app/(merchant)/org/[orgSlug]/(org)/overview-logic.ts`, `overview-logic.test.ts`

**Interfaces:**
- Consumes: `summarizeRevenue`, `CurrencyRevenue` from `@/app/admin/dashboard-logic`; `isSale`, `isCompletedDonation`, `isToFulfil`, `isToConfirm`, `isUnderpaid`.
- Produces:
  ```ts
  export type DonationTotal = { currency: string; last30: number; count30: number }
  export type SalesSummary = { sales: CurrencyRevenue[]; donations: DonationTotal[] }
  export function salesSummary(orders: OverviewOrder[], now: number): SalesSummary
  export type StoreActivity = { sales30: number; currency: string | null; openOrders: number }
  export function storeActivity(orders: OverviewOrder[], now: number): Map<string, StoreActivity>
  ```
  `sales` = `summarizeRevenue` over `isSale` orders. `donations` = completed donations in the last 30 days, per upper-cased currency. `openOrders` = to-fulfil + to-confirm + underpaid (≤30 d) for that store. `sales30` per store over `isSale` orders in the last 30 days, `currency` = that store's most common order currency (null when no orders).

- [ ] **Step 1: Write failing tests:**
  - **KES 1 000 + USD 20 sales → two `sales` entries, never summed** (Review Focus 5).
  - a completed donation of 500 KES appears in `donations`, not in `sales`; an incomplete donation appears in neither (Review Focus 3).
  - a refunded order is excluded from `sales`.
  - `storeActivity`: store A with 2 sales (1 000 + 500) in 30 d, 1 sale 40 d ago, 1 to-fulfil → `{ sales30: 1500, currency: 'KES', openOrders: 1 }` (the paid unfulfilled sale counts in both).
- [ ] **Step 2: Run to verify it fails** (same command as Task 3).
- [ ] **Step 3: Implement** `salesSummary` and `storeActivity`.
- [ ] **Step 4: Run to verify it passes.**
- [ ] **Step 5: Commit** `git commit -am "feat(org): sales, donations and per-store activity for the overview"` (only the two overview-logic files are modified).

---

### Task 5: `AttentionList` in the UI kit

**Files:**
- Create: `packages/ui/src/kit/attention-list.tsx`
- Modify: `apps/web/app/admin/dashboard-view.tsx` (replace local `Attention` with `AttentionList`)

**Interfaces:**
- Produces:
  ```tsx
  export type AttentionEntry = { id: string; icon: string; title: React.ReactNode; detail?: string; href: string; action?: string }
  export function AttentionList(props: { title?: string; items: AttentionEntry[]; clearMessage: string }): JSX.Element
  ```
  Empty `items` renders the existing one-line "check_circle" clear message. Non-empty renders the current admin amber section (same classes as `dashboard-view.tsx` `Attention`), each row a `next/link` `Link` with icon, title, optional muted `detail` line, and either the `action` text styled as `buttonClass('primary','sm')` or the arrow icon. `title` defaults to "Needs attention". Absolute hrefs (storefront origin) work through `Link`.

- [ ] **Step 1: Implement** `attention-list.tsx` (presentational; no unit test, matching the other kit components).
- [ ] **Step 2: Switch the admin dashboard** to `<AttentionList items={d.attention.map(a => ({ id: a.id, icon: a.icon, href: a.href, title: <><span className="font-semibold tabular-nums">{a.count.toLocaleString()}</span> {a.label}</> }))} clearMessage="All clear. Nothing is waiting on you." />`.
- [ ] **Step 3: Verify the admin preview is unchanged:** with the web dev server running, screenshot `/dev-ui` and `/dev-ui?clear=1` (use `node .claude/skills/run-mcloud/driver.mjs screenshot /dev-ui`) and compare with the current look: amber list with two rows, and the "All clear" line.
- [ ] **Step 4: Typecheck** `npx turbo run typecheck --filter=@mcloud/web --filter=@mcloud/ui --concurrency=1` → success.
- [ ] **Step 5: Commit**
  ```bash
  git add packages/ui/src/kit/attention-list.tsx apps/web/app/admin/dashboard-view.tsx
  git commit -m "refactor(ui): AttentionList kit component from the admin dashboard"
  ```

---

### Task 6: Overview view and fixture preview

**Files:**
- Create: `apps/web/app/(merchant)/org/[orgSlug]/(org)/overview-view.tsx`
- Create: `apps/web/app/dev-ui/org-overview/page.tsx`

**Interfaces:**
- Consumes: Tasks 3–5 types; `Panel`, `PageHeader`, `Table/Tr/Td`, `Avatar`, `Badge`, `EmptyState`, `Delta`, `Sparkline`, `LoadError`/`Notice`, `buttonClass` from `@mcloud/ui/kit/*`; `PlanBadge`; `storefrontUrl`, `storefrontDisplayUrl`, `storeSettingsUrl` from `@mcloud/merchant/storefront-url`.
- Produces:
  ```ts
  export type OverviewStoreRow = { id: string; name: string; slug: string; logo_url: string | null; icon_url: string | null; custom_domain: string | null; plan: Plan; orgSlug: string }
  export type OverviewData = {
    now: number
    org: { name: string; slug: string }
    firstName: string
    canManage: boolean
    needsYou: { items: NeedsYouItem[]; complete: boolean }
    sales: SalesSummary | null              // null = failed
    ordersCapped: boolean
    activity: Map<string, StoreActivity>    // empty when orders failed
    stores: OverviewStoreRow[]
    otherStores: OverviewStoreRow[]
    wallet: { balanceCents: number; runwayDays: number | null } | null   // null for members or on error
    servers: { running: number; stopped: number } | null                 // null when the org has none
  }
  export default function OverviewView(props: { data: OverviewData }): JSX.Element
  ```

Layout (spec §The page, mockup A): header (org name, `Good ${morning|afternoon|evening}, ${firstName}` in Africa/Nairobi time, a count line `${n} thing${s} need${s?'':'s'} you` when n>0, one primary **New store** button when `canManage`); then a `lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]` grid. Main column: `AttentionList` titled "Needs you" (if `!complete`, a `Notice` "Some of this couldn't load, so this list may be incomplete." above it and **never** the clear message; clear message: "All clear — nothing needs you."), Sales panel (per currency like admin `RevenuePanel`, plus a donations line `${formatMoney} donations`; `LoadError`-style message when `sales === null`; hidden when no stores), Stores panel (all stores; row: avatar, name, display URL, `sales30` muted line, amber `Badge` "`${openOrders}` open" when > 0, `PlanBadge` only when paid, links **Visit** → `storefrontUrl` and **Manage** → `storeSettingsUrl(row.orgSlug,row.slug)`), then "Also managing" group for `otherStores`. Side column (stacks below on phones): Wallet panel (balance, "covers about N days" when `runwayDays !== null`, link Billing) when `wallet`, Servers line when `servers`. No stat strip, no Members panel.

- [ ] **Step 1: Write the fixture page** `/dev-ui/org-overview` (404 in production like `/dev-ui/page.tsx`), wrapped in the org `AppShell` the same way `org-shell.tsx` does, with `?state=` `busy` (default: Spiritbulb, wallet 200 cents, Pro renewal in 3 days, 3+1 to fulfil, 1 to confirm, KES and USD stores, one other-org store), `clear`, `empty` (no stores), `member` (`wallet: null`, no money items), `error` (`complete: false`, `sales: null`). Build `OverviewData` by calling the real Task 3–4 functions on fixture orders/subs, not by hand-writing items.
- [ ] **Step 2: Implement `overview-view.tsx`** per the layout above.
- [ ] **Step 3: Screenshot every state** at 390×844 and 1440×900, light and dark (the scratch Playwright script from brainstorming, or `driver.mjs screenshot /dev-ui/org-overview?state=…`). Check: Needs you is the first thing below the header on a phone; `error` state shows the notice and no "All clear"; `member` shows no wallet; no horizontal scroll at 390 px.
- [ ] **Step 4: Typecheck + lint** `npx turbo run typecheck lint --filter=@mcloud/web --concurrency=1` → 0 errors, no warnings in the new files.
- [ ] **Step 5: Commit**
  ```bash
  git add "apps/web/app/(merchant)/org/[orgSlug]/(org)/overview-view.tsx" apps/web/app/dev-ui/org-overview/page.tsx
  git commit -m "feat(org): overview view with fixture preview"
  ```

---

### Task 7: Wire the page to real data

**Files:**
- Create: `apps/web/app/(merchant)/org/[orgSlug]/load-org.ts`
- Modify: `apps/web/app/(merchant)/org/[orgSlug]/layout.tsx`, `apps/web/app/(merchant)/org/[orgSlug]/(org)/layout.tsx`, `apps/web/app/(merchant)/org/[orgSlug]/(org)/page.tsx` (rewrite)

**Interfaces:**
- Produces:
  ```ts
  export const loadOrg: (slug: string) => Promise<OrgRow | null>   // React cache(); throws on query error (keeps today's message)
  export const loadMembership: (orgId: string, userId: string) => Promise<{ role: string } | null>  // cache()
  ```
- Consumes: everything above; `getWalletBalanceCents` (`@/lib/wallet`); `getStorePlans`.

Page data flow, after session + `loadOrg` + `loadMembership` (404 when either missing, as today):
1. In parallel: user name; org stores (`id, name, slug, logo_url, icon_url, custom_domain, currency, type`, newest first); other-org managed stores (today's `store_members` query); servers (`id, state`) for the org.
2. Then in parallel, each wrapped so a failure becomes `null`/`{status:'error'}` instead of throwing: `getStorePlans(storeIds)`; orders for the org's store ids, last 60 days, select `store_id, status, fulfillment_status, total, currency, created_at, is_donation:metadata->>isDonation, payment_status:metadata->>payment_status`, `.limit(10_000)`; and **only when `canManage`**: `getWalletBalanceCents(org.id)`, `store_subscriptions` (`store_id, plan, status, period_end`) with `status 'active'` for the store ids, `server_billing` (`hourly_rate_cents, servers!inner(state)`) for the org with `suspended_at is null` and `servers.state = 'started'`.
3. Build `NeedsYouInput` (`orderHref = (slug, f) => \`${storeSettingsUrl(orgSlug, slug, 'orders')}?filter=${f}\``), call `needsYou`, `salesSummary`, `storeActivity`, `walletRunwayDays`, render `OverviewView`. Skip the orders query when there are no stores.

- [ ] **Step 1: Add `load-org.ts`** and switch both layouts and the page to it (one org query per request).
- [ ] **Step 2: Rewrite `page.tsx`** per the flow above. Remove the `as any` casts with small typed helpers for the embedded relations.
- [ ] **Step 3: Run the existing web tests** `npm test -w @mcloud/web` → all pass (route-kind and browser-db guards included).
- [ ] **Step 4: Screenshot the real page** `/org/spiritb` signed in (reuse the saved Playwright session state from brainstorming if still valid; otherwise sign in once via `/dev-login`), 390 and 1440 px, light and dark. Check the wallet item appears for KSh 2 and that every order row link opens the storefront Orders page with the right filter tab selected.
- [ ] **Step 5: Commit**
  ```bash
  git add "apps/web/app/(merchant)/org/[orgSlug]"
  git commit -m "feat(org): overview answers top-up and orders first"
  ```

---

### Task 8: Full verification and docs

- [ ] **Step 1:** `npx turbo run typecheck lint test --concurrency=1` → all tasks successful, 0 lint errors.
- [ ] **Step 2:** `NODE_ENV=production npx turbo run build --filter=@mcloud/web --filter=@mcloud/storefront --concurrency=1` (routing and layouts changed) → success. Stop the dev server first if memory is tight.
- [ ] **Step 3:** Write `docs/test-runs/2026-11-27-org-overview/` with the screenshots from Tasks 6–7 and a short note (what was checked, pass/fail per state). Do not commit the Playwright session state.
- [ ] **Step 4:** Mark the spec `Status: implemented`, and tick any `docs/CLEANUP.md` item this resolves (search it for "org hub" / "overview").
- [ ] **Step 5: Commit** `git commit -m "docs(org): overview test run and spec status"`.
