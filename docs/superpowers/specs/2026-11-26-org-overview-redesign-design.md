# Org Overview redesign

Date: 2026-11-26 · Status: ready for approval · Page: `apps/web/app/(merchant)/org/[orgSlug]/(org)/page.tsx`

## Why

The org Overview (`/org/<slug>`) is what an org owner sees after signing in. Today it lists what the org
owns: a stat strip (stores, servers, members), a stores table whose only column is the plan badge, a
servers panel and a members list. Every fact appears twice, nothing on it is about how the business is
doing, and the one urgent fact on a real account (wallet at KSh 2) is a small pill in the top bar.
Screenshots of the current page: taken 2026-11-26 during brainstorming, not committed.

The owner opens this page to answer two questions:

1. **Do I need to top up (or renew)?**
2. **Do any orders need me?**

The redesigned page answers those first and in the first phone screen. Everything else supports them.

## Goals

- Both questions answered above the fold on a 390 px phone, most urgent item first.
- When nothing needs the owner, say so in one line and get out of the way.
- A 30-day sales summary and a per-store activity list below that.
- Rules about money and orders live in pure, tested logic.

## Non-goals

- No change to billing, renewal, wallet charging or order state. The page reads; it never writes.
- No new analytics (visitors, conversion). Store-level analytics stay in store settings.
- No redesign of the Stores, Members, Servers or Billing pages.
- No auto-renewal of plans. (Found during design: plans do not renew from the wallet; see Constraints.)

## Anti-goals (would make this a failure even if it works)

- Telling the owner to top up when nothing is due, or failing to tell them when a plan is about to lapse.
- Counting donations as orders to fulfil, or adding donations into sales.
- A page that is slower or flakier than today's because one failed query blanks it.
- Reading `stores.is_pro` for anything (use `getStorePlans` / `resolvePlan`).

## Constraints (found in the code)

- **Plans do not auto-renew.** A paid `store_subscriptions` row runs to `period_end`; an hourly pg_cron
  job marks it `expired` (`migrations/20261105_expire_store_subscriptions.sql`) and the store drops to
  Free. Renewal is a manual purchase on org Billing (`billing/actions.ts`, `purchase_store_plan`). Rows with
  no `period_end` (admin grants) never expire. Prices: `PLAN_PRICE_KES` in `packages/merchant/src/plans.ts`
  (hobby 795, pro 2795).
- **Servers are charged hourly from the wallet** (`server_billing.hourly_rate_cents`, `suspended_at`;
  ledger kind `hourly_charge` in `apps/web/lib/wallet.ts`). The charging job was not found in this repo;
  the page reads rates and does not depend on which job charges them.
- **Low-balance threshold** is KES 750, today a constant inside `apps/web/components/wallet-balance.tsx`
  (client only). Wallet balance: `getWalletBalanceCents(orgId)` in `apps/web/lib/wallet.ts`.
- **Shop vs NGO is per store** (`stores.type`), and one org can hold both (Spiritbulb does).
- **Donations are orders** with `metadata.isDonation = 'true'`; a donation counts as received when
  `metadata.payment_status = 'completed'` (same rule as `store_overview_totals`, storefront
  `lib/campaigns.ts`, `overview-series.ts`). That rule must move to `@mcloud/merchant` so web can use it;
  web must not import from storefront.
- **Order states:** `status` ∈ pending, paid, refunded, cancelled; `fulfillment_status` ∈ unfulfilled,
  partially_fulfilled, fulfilled (`PAYMENT_STATUSES` / `FULFILLMENT_STATUSES` in
  `apps/storefront/components/store/order-logic.ts`, matching the DB check constraints). The payment
  attempt's outcome lives in `metadata.payment_status` ∈ pending, submitted, failed, underpaid, completed
  (`apps/web/lib/palpluss-store-payments.ts`, the stk-push routes). Checkout creates a `pending` order
  before the STK push, so abandoned and failed attempts stay `status = 'pending'`. An underpaid order is
  `status = 'pending'` with `metadata.payment_status = 'underpaid'`.
- **Renewing early adds a row.** `purchase_store_plan` inserts a new `active` row starting at the old
  `period_end`; the old row stays `active` until it passes. A store can have several active paid rows.
- **Billable servers** are started and not suspended (`listBillableServers` in `apps/web/lib/wallet.ts`).
- **Orders are acted on in store settings**, on the storefront origin:
  `storeSettingsUrl(orgSlug, storeSlug, 'orders')`. That page (`components/store/order-settings.tsx`) keeps
  its filter in client state (`all | pending | paid | fulfilled | cancelled`) and ignores the URL.
- **Security:** `createClient()` is service-role. The page already checks session + `org_members`
  membership; every new query must be scoped to the org's own store ids / org id.
- Repo rules: pure logic in `*-logic.ts` with sibling `.test.ts`; `@mcloud/ui/kit` for UI; match file style
  (4-space, no semicolons in this page).

## Approaches considered

1. **Server page + pure logic (chosen).** Parallel Supabase queries in the page (as the admin dashboard
   does), all rules in `org-overview-logic.ts` with tests, and a `/dev-ui/org-overview` fixture preview.
   Fits repo conventions, no schema change.
2. **One SQL function `org_overview(org_id)`.** One round trip, but rules in SQL are harder to test and this
   repo has been hurt by function drift (SPI-65).
3. **Option 1 with per-section streaming (Suspense).** Faster first paint, more moving parts and skeleton
   states. Easy to move to later if the page is slow.

Picked 1: correctness about money matters most and is easiest to test there; volumes per org are small.

## The page (decided in brainstorming)

Layout A from the mockups: one "Needs you" list, then sales, then stores. Mobile first; desktop uses two
columns.

```
Phone                                   Desktop (lg+)
┌───────────────────────────┐           ┌ Needs you ───────────────┐ ┌ Wallet ─────┐
│ Spiritbulb                │           │ …                        │ │ KSh 2       │
│ Good evening, Bentley     │           ├ Sales · 30 days ─────────┤ ├ Servers ────┤
│ 5 things need you         │           ├ Stores ──────────────────┤ │ 2 running   │
│ ┌ Needs you ────────────┐ │           └──────────────────────────┘ └─────────────┘
│ │ Renew spiritb's Pro…  │ │
│ │ 3 to fulfil · Munch › │ │
│ │ 1 to fulfil · spiritb›│ │
│ │ 1 payment to confirm ›│ │
│ └───────────────────────┘ │
│ Sales · last 30 days      │
│ Stores                    │
└───────────────────────────┘
```

### Who sees what

Owners and admins see everything below. Members (`org_members.role = 'member'`) see the order items,
sales and stores, but not the wallet/renewal items or the Wallet panel: they cannot act on them and the
money details are not theirs. The page does not query wallet, subscriptions or server billing for members,
and the "N things need you" count and the all-clear line count only what that viewer sees.

### Header

Org name, greeting, a count line ("5 things need you" / nothing when clear). One primary action,
**New store** (owners/admins only). "Create server" leaves the header.

### 1. Needs you

Amber list (reuse/extract the admin `Attention` pattern into `@mcloud/ui/kit`). Order:

1. **Wallet / renewal items** (one per case):
   - **Plan expiring:** the store's paid coverage ends within **7 days**, where coverage end = the latest
     `period_end` across all its active paid rows (so a store already renewed early is not listed; a store
     with any active row without `period_end` is never listed). The item names the plan and price of that
     latest row. A Pro row ending while a later Hobby row continues is not flagged (the store stays paid).
     *(Builder-check call, not discussed with the owner.)*
     Text: "Renew <store>'s <Plan> · expires in N days". If wallet balance < price, add
     "top up KSh <shortfall> first" and the action is **Top up** (→ org Billing / top-up flow);
     otherwise the action is **Renew** (→ org Billing). Already-expired plans are not listed.
   - **Servers running low:** if the org has billable servers (started, not suspended), runway = balance ÷ summed hourly rate.
     Listed when runway < **7 days**: "Wallet covers about N days of servers · Top up".
   - **Fallback:** when neither of the above applies and balance < KES 750: "Wallet is low (KSh X) · Top up".
2. **Orders to fulfil:** `status = 'paid'` and `fulfillment_status` in (`unfulfilled`,
   `partially_fulfilled`) or null, excluding donations. One row per store: "N to fulfil · <store>".
3. **Payments to confirm:** `status = 'pending'` and `metadata.payment_status` in (`pending`, `submitted`,
   `failed`) or missing, created between **1 hour and 48 hours** ago, excluding donations and underpaid
   (item 4). One row per store: "N payments to confirm · <store> · oldest waiting 3 h". Why: the owner
   confirms by hand when a customer paid the till directly or the STK prompt failed, so failed attempts
   must show; the 48-hour window keeps abandoned checkouts from piling up.
4. **Underpaid:** `status = 'pending'` and `metadata.payment_status = 'underpaid'`, within 30 days,
   excluding donations. One row per store.

Order rows link to that store's Orders page in settings, pre-filtered (see Storefront change).
When the list is empty: one line, "All clear — nothing needs you", plus the wallet runway if servers exist.

### 2. Sales · last 30 days

Per currency (stores can differ): sales total for paid/completed non-donation orders in the last 30 days,
% change vs the 30 days before, order count, sparkline of daily totals (reuse `summarizeRevenue` shape from
`apps/web/app/admin/dashboard-logic.ts`, moved or generalised). Donations on a separate line
("KSh 9,300 donations") using the completed-donation rule. Hidden when the org has no stores.

### 3. Stores

Org's own stores, newest first, all of them (no cap of 8). Each row: avatar, name, display URL, sales in
the last 30 days, an amber badge with that store's open-order count if any, plan badge only when paid,
and two actions: **Visit** (live storefront) and **Manage** (settings). Stores the user manages in other
orgs go in a separate small "Also managing" group below, so the Stores count and list agree.
Empty state as today.

### 4. Sidebar (desktop) / bottom (phone)

- **Wallet:** balance and runway ("covers about N days" when servers exist), link to Billing.
- **Servers:** one line, "N running · M stopped", only when the org has servers.
- **Members** panel and the stat strip are removed.

## Storefront change (small, needed for the links)

`order-settings.tsx` reads an initial filter from `?filter=` and gains two filters in `order-logic.ts`:
`to-fulfil` (paid, not fulfilled, not a donation) and `underpaid` (`metadata.payment_status =
'underpaid'`), plus `to-confirm` matching "payments to confirm", all using the same rules as the Overview
(shared from `@mcloud/merchant`). The existing `pending` filter is left as it is. Unknown
values fall back to `all`. Settings pages are dynamic, so reading the param is safe (the ISR rule applies
only to public store pages).

## Data loading (page)

After the existing org + membership check, in parallel:

- org stores (`id, name, slug, type, currency, logo_url, icon_url`), other-org managed stores (as today)
- plans: `getStorePlans(storeIds)`; subscriptions with `period_end` in the next 7 days (`store_id, plan,
  amount, period_end, status`)
- wallet balance (`getWalletBalanceCents`), `server_billing` rows + `servers.state` for the org
- orders for the org's store ids, last 60 days, columns `store_id, status, fulfillment_status, total,
  currency, created_at, metadata`, capped (as admin: 10 000) with the cap flagged in the UI

A failed query degrades its own section ("Couldn't load sales · Retry") instead of failing the page;
the Needs-you list says so if any of its inputs failed, so "All clear" is never shown on missing data.

## Code shape

- `apps/web/app/(merchant)/org/[orgSlug]/(org)/overview-logic.ts` + `.test.ts`: pure functions —
  `needsYou(input, now)`, `salesSummary(orders, now)`, `storeActivity(orders, stores, now)`,
  `walletRunway(balanceCents, rates)`. No I/O.
- `overview-view.tsx`: presentational, takes one `OverviewData` (like admin `DashboardView`).
- `page.tsx`: auth, queries, calls the logic, renders the view.
- `apps/web/app/dev-ui/org-overview/page.tsx`: fixture preview (busy / all-clear / no-stores states).
- `packages/merchant`: `isCompletedDonation(order)` and `LOW_BALANCE_THRESHOLD_KES`; wallet pill imports
  the constant.
- Load the org once per request with React `cache()` shared by the two layouts and the page.

## Testing

- Unit tests for every rule above, including: donation never counted as to-fulfil or as sales; pending
  under 1 h and over 48 h excluded; failed prompts included, underpaid not double-counted; members get no wallet items; admin-grant subscription (no `period_end`) never listed; shortfall
  math; runway with suspended servers excluded; multi-currency split; all-clear only when inputs loaded.
- Storefront: `order-logic` tests for the new filters and `?filter=` parsing.
- Screenshot check with `/run-mcloud` at 390 px and 1440 px, light and dark, against the fixture preview
  and a real org.
- `npx turbo run typecheck lint test --concurrency=1` before done.

## Left to the builder

- Exact copy, icons and spacing within the UI kit.
- Whether to extract the admin `Attention` component or write a sibling.
- How the Billing link targets a specific store's renewal (query param or plain link to Billing).
