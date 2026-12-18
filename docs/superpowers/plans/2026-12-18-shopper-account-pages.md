# Shopper account pages Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reach-branded shopper sign-in with a one-time, server-enforced terms consent, plus a visual pass on the sign-in and account pages.

**Architecture:** A service-role table records each shopper identity's (WorkOS user id) acceptance of a versioned terms text. `getStoreCustomer()` returns null until the identity has accepted, so every customer route refuses without edits. The `me` route reports `needsTerms`, and a new route records acceptance. In the browser, `CustomerAuthContext` exposes `user` only after acceptance and `pendingTerms` before it. `ShopperSignIn` renders the consent step whenever `pendingTerms` is set.

**Tech Stack:** Next 16 App Router, React 19, Tailwind 4 with `--sf-*` tokens, Supabase service-role client, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-18-shopper-account-pages-design.md`

## Global Constraints

- Colours only from `--sf-*` tokens (`apps/storefront/lib/no-fixed-colours.test.ts` covers all the account files and `ShopperSignIn.tsx`).
- Nothing under `app/(storefront)/store/[slug]` reads cookies/headers or imports `@mcloud/auth/shopper` (`public-cache.test.ts`).
- Consent copy, verbatim: heading "Welcome to Reach", line "Your Reach account works in every Reach store.", checkbox "I accept Spiritbulb's terms of service and allow Reach to create and manage my account for this store and other stores in the marketplace." with "terms of service" linking to `https://www.spiritb.uk/terms` (new tab, `rel="noopener noreferrer"`), button "Continue".
- Sign-in panel heading: "Sign in with your Reach account", with the store's name underneath.
- Terms version constant: `SHOPPER_TERMS_VERSION = '2026-12-18'`.
- Schema change starts as `migrations/20261218c_shopper_terms_acceptances.sql`. Applying it to the live DB (shared by staging and prod) needs the user's go-ahead.
- Match the surrounding file's style (storefront uses 4 spaces, no semicolons). Commits use `type(scope): summary` with no co-author lines. Use `feat(storefront)` for the consent step and `chore(storefront)` for visuals.
- Before/after screenshots on the `spiritb` store only (never `locd26`). They are not committed.

## Review Focus

- A shopper who was signed in before deploy (existing cookie, no acceptance) must see the consent step on the account page and at checkout, not a broken page or a silent 401. Test in Task 2 (`authStateFromMe` with `needsTerms: true`).
- Returning from Google lands with a session but no acceptance: the panel must show the consent step, not the email field. Covered by the same mapping, and checked by hand in Task 4.
- A custom-domain (store-scoped) session must record and read acceptance by the same WorkOS user id. Test in Task 1 (`acceptanceRow` uses `session.userId`).
- Double-clicking Continue (or two tabs) must not error: acceptance is idempotent (`upsert … onConflict user_id`). Asserted in Task 1's source test.
- Sign out from the consent step clears the session and returns the panel to the email step. Checked by hand in Task 4.

---

### Task 0: Before screenshots

- [ ] **Step 1:** Use `/run-mcloud` to start the storefront and screenshot `spiritb` at desktop and mobile widths: `/store/spiritb/account/login`, the checkout sign-in panel, and `/store/spiritb/account/dashboard` (signed in, each tab). Save to the scratchpad as `before-*.png`.

### Task 1: Terms record and server enforcement

**Files:**
- Create: `migrations/20261218c_shopper_terms_acceptances.sql`
- Create: `apps/storefront/lib/shopper-terms-logic.ts` + `shopper-terms-logic.test.ts`
- Create: `apps/storefront/lib/shopper-terms.ts`
- Create: `apps/storefront/app/api/store/[slug]/auth/terms/route.ts`
- Modify: `apps/storefront/lib/customer-auth.ts`, `apps/storefront/app/api/store/[slug]/auth/me/route.ts`, `packages/db/src/database.types.ts` (splice by hand; see memory on sb-typegen drift)

**Interfaces:**
- Produces: `SHOPPER_TERMS_VERSION: string`. `hasAcceptedTerms(row: { terms_version: string } | null, version?: string): boolean`. `acceptanceRow(s: { userId: string; email: string }, storeId: string, version?: string): { user_id; email; terms_version; store_id }` (in `-logic.ts`). `shopperHasAcceptedTerms(userId: string): Promise<boolean>` and `recordShopperTerms(session, storeId): Promise<boolean>` (in `shopper-terms.ts`).
- `GET /auth/me` → `{ email: string | null, needsTerms: boolean }`.
- `POST /auth/terms` with JSON `{ accepted: true }` → 204, or 401 without a session, 400 if `accepted !== true`, 415 if not JSON.

- [ ] **Step 1: Migration.** Table `public.shopper_terms_acceptances (user_id text primary key, email text not null, terms_version text not null, store_id uuid references stores(id) on delete set null, accepted_at timestamptz not null default now())`. RLS on, no policies, table comment, following `20261218b_shopper_handoff_tickets.sql`. A newer version replaces the row (upsert).
- [ ] **Step 2: Failing tests** in `shopper-terms-logic.test.ts`: `hasAcceptedTerms(null) === false`; `hasAcceptedTerms({ terms_version: '2026-12-18' }) === true`; `hasAcceptedTerms({ terms_version: '2025-01-01' }) === false`; `acceptanceRow({ userId: 'user_1', email: 'Jane@X.co' }, 'store-a')` deep-equals `{ user_id: 'user_1', email: 'jane@x.co', terms_version: '2026-12-18', store_id: 'store-a' }`. Add source tests: `customer-auth.ts`'s `getStoreCustomer` calls `shopperHasAcceptedTerms(session.userId)` before any `.from('customers')`; `shopper-terms.ts` uses `.upsert(` with `onConflict: 'user_id'`; the terms route starts with `// @route-kind: public — ` and calls `getShopperSession()` and `isJsonRequest(`.
- [ ] **Step 3: Run** `cd apps/storefront && node --import ../../scripts/ts-resolve.mjs lib/shopper-terms-logic.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 4: Implement** the logic file, `shopper-terms.ts` (service-role reads and upserts), the gate in `getStoreCustomer` (return null when not accepted; respect the existing store-scope check first), `me` adding `needsTerms` (true only when signed in and not accepted), and the terms route (store must be active; session scope must match the store, as in `me`; reason line "records the caller's own consent from their shopper cookie"). Add the table to `database.types.ts`.
- [ ] **Step 5: Run** the test file and `npm test -w @mcloud/storefront`. Expected: PASS, including `route-kinds` and `customer-provisioning`.
- [ ] **Step 6: Commit** `feat(storefront): shoppers accept Reach terms once before using their account`.

### Task 2: Consent step and Reach branding in the sign-in panel

**Files:**
- Create: `apps/storefront/lib/shopper-auth-state-logic.ts` + `.test.ts`
- Modify: `apps/storefront/contexts/CustomerAuthContext.tsx` (keep the path: themes import it), `apps/storefront/components/store/ShopperSignIn.tsx`

**Interfaces:**
- Consumes: Task 1's `me` shape and `POST /auth/terms`.
- Produces: `authStateFromMe(body: { email?: string | null; needsTerms?: boolean } | null): { user: { email: string } | null; pendingTerms: { email: string } | null }`. The context gains `pendingTerms` and `acceptTerms(): Promise<{ error: string | null }>`; `user` keeps its type.

- [ ] **Step 1: Failing tests:** `authStateFromMe(null)` → both null; `{ email: 'a@b.co', needsTerms: false }` → user set, pendingTerms null; `{ email: 'a@b.co', needsTerms: true }` → user null, pendingTerms `{ email: 'a@b.co' }`; `{ email: null, needsTerms: true }` → both null.
- [ ] **Step 2: Run** it. Expected: FAIL.
- [ ] **Step 3: Implement** the mapping and use it in `refresh()`. `acceptTerms` posts `{ accepted: true }` to `terms`, then refreshes.
- [ ] **Step 4: Panel.** At the top of `ShopperSignIn`, add the Reach mark (`/brand/reach-mark-light.svg` / `-dark.svg`, or `reach-icon.svg` if one icon reads on both schemes; check the SVGs), the heading from Global Constraints, and the store name from `StoreContext`. When `pendingTerms` is set, render the consent step instead of email/code: the copy from Global Constraints, Continue disabled until the box is ticked, the shopper's email shown, and "Not you? Sign out" (`signOut`). Then call `onSignedIn?.()` once accepted.
- [ ] **Step 5: Run** `npm test -w @mcloud/storefront` and `npx turbo run typecheck --filter=@mcloud/storefront`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(storefront): Reach sign-in panel with a one-time terms step`.

### Task 3: Visual pass on the sign-in and account pages

**Files:**
- Modify: `apps/storefront/app/(storefront)/store/[slug]/account/login/page.tsx`, `.../account/dashboard/page.tsx`, `.../account/layout.tsx` (spinner only if needed), `ShopperSignIn.tsx` (styling)

- [ ] **Step 1: Survey** 4–6 well-regarded shopper account and sign-in pages (e.g. Shopify customer accounts, Allbirds, Everlane, Aesop, Jumia) and note the patterns to adopt, in three lines for the user.
- [ ] **Step 2: Login page:** a centred card on the store background, with the panel inside. Remove the old "New here?" line; the panel's Reach heading replaces it.
- [ ] **Step 3: Dashboard:** a header with greeting (first name or email) and sign out, then tabs Orders / Wishlist / Details. Details merges the current profile and addresses tabs. Orders are cards: number, date, `StatusBadge`, total via the store currency helper, item thumbnails/count, linking to `/orders/[orderNumber]`. Each tab has an empty state with a "Continue shopping" link. Wishlist is a responsive product grid. Fetches and saves stay as they are.
- [ ] **Step 4: Run** `npm test -w @mcloud/storefront` (no-fixed-colours, public-cache) and `npx turbo run lint --filter=@mcloud/storefront`. Expected: PASS, no new warnings.
- [ ] **Step 5: Commit** `chore(storefront): tidy the shopper sign-in and account pages`.

### Task 4: Verify and ship-ready

- [ ] **Step 1:** Ask the user before applying `migrations/20261218c_shopper_terms_acceptances.sql` to the live database (`npm run db:migrate`; `npm run db:status` first).
- [ ] **Step 2:** With `/run-mcloud` on `spiritb`: email-code sign-in shows the consent step; Continue is blocked until ticked; after Continue you land on the dashboard; signing in again skips the step; sign-out from the step works; checkout shows the step for a not-yet-accepted session. Take `after-*.png` screenshots matching Task 0.
- [ ] **Step 3:** `npx turbo run typecheck lint test --concurrency=1` (no dev server running), then `NODE_ENV=production npx turbo run build --concurrency=1`. Expected: all green.
- [ ] **Step 4:** Mention the table in `docs/architecture.md` next to the shopper handoff tickets, then commit `docs: shopper terms acceptance`.
