# Code Review: repository follow-up (`staging` @ `a8ca6b08`)

**Date:** 2026-12-20
**Scope:** Recent changes since [2026-12-04-full-repo.md](2026-12-04-full-repo.md) (checkout/guest checkout, shopper WorkOS auth and terms acceptance, custom-domain links, payments/webhooks, integrations, and still-open items).
**Note:** `apps/nuru` and `tools/server-agent` were not re-reviewed in depth in this pass.

## Verification

- `npx turbo run typecheck lint test --concurrency=1`: **24/24 tasks passed** (3m10s), **272/272 test files passed**:
  - `storefront` 100, `web` 80, `merchant` 31, `nuru` 17, `agent-protocol` 8, `ui` 8, `liquid` 6, `auth` 6, `reverb-upcloud` 5, `themes` 3, `db` 2, `verticals` 2, `whatsapp` 2, `agent-relay` 1, `mail` 1.
- Lint: **0 errors**, **157 warnings** (`@mcloud/storefront`: 94, `@mcloud/web`: 63, `@mcloud/nuru`: 0).
- Not run: `next build` (requires production env vars and network for Google Fonts).

## What improved since 2026-12-04

- **Shopper auth & custom-domain handoff** are solidly designed: host-only `mc-shopper` cookies, exact platform-host check (`apps/storefront/lib/shopper-scope-logic.ts:25-30`), single-use 60 s hashed ticket bound to a cookie (`apps/storefront/app/api/shopper/callback/route.ts`, `apps/storefront/app/api/shopper/ticket/route.ts`), and RLS-on/no-policy service-role tables (`migrations/20261218b_shopper_handoff_tickets.sql`, `migrations/20261218c_shopper_terms_acceptances.sql`).
- **Prior findings fixed:**
  - `sanitizeRelativePath` (`packages/auth/src/routes.ts:32-50`) now rejects control characters and validates same-origin resolution.
  - `apps/storefront/app/api/store/[slug]/customers/route.ts:26-41` now uses `requireStoreAccess` and `customerSearchFilter`.
  - `apps/storefront/app/api/store/[slug]/checkout/mpesa-code/route.ts:58-86` now guards transitions with `withMetadataGuards`.
  - `apps/storefront/Dockerfile:8-12` now copies all workspace manifests required by `npm ci`.
  - Custom-domain theme links are now guarded by `packages/themes/src/store-links.test.ts`.

---

## Findings

### High

1. **PayPal capture lacks status guards and swallows DB failures**
   `apps/web/app/api/payments/paypal/capture-order/route.ts:109-144`
   - Both the underpayment update (L111-119) and the `paid` update (L123-136) filter only on `.eq('id', order.id)` with no `.eq('status', 'pending')`. Concurrent requests can both flip the order and fire `notifyPaidOrder` twice, and a `cancelled` or `fulfilled` order can be overwritten to `status: 'paid'`, `fulfillment_status: 'unfulfilled'`.
   - On DB update error (L138-144), it logs and still redirects to `done()`, telling the shopper payment succeeded while the order stays `pending`.
   - Also calls `getAccessToken()` twice per request (L33, L42).

2. **Daraja callback & settlement still mutate non-pending orders / trust unsigned body on failure & underpayment**
   `apps/web/app/api/payments/mpesa/callback/route.ts:43-91`, `packages/merchant/src/daraja.ts:90-106`
   - `callback/route.ts` only skips `order.status === 'paid'` (L43). Its underpayment branch (L57-68) writes body-supplied `Amount`/`MpesaReceiptNumber` before calling `confirmDarajaPayment`, and its failure branch (L81-91) writes `payment_status: 'failed'` directly from the unsigned body without checking `status === 'pending'`.
   - `settleDarajaOrder` (L104) uses `.neq('status', 'paid')` instead of `.eq('status', 'pending')` and resets `fulfillment_status: 'unfulfilled'`.

3. **Order creation can orphan empty orders & checkout stock check won't scale past 1,000 rows**
   `apps/storefront/lib/orders.ts:198-211`, `apps/storefront/app/api/store/[slug]/checkout/route.ts:223-251`
   - In `orders.ts` (L198-211), if inserting `order_items` fails, the `orders` row stays behind with 0 items and full `total`. Retries with the same `idempotencyKey` hit `findPrior()` and return that empty order as `created: false`. Clean up the order row on failure or move creation into a Postgres function (also helps the Neon move).
   - In `checkout/route.ts` (L226-243), the stock-hold query pulls every non-cancelled/non-refunded `order_items` row for `trackedIds` into memory with no SQL age filter on pending orders (>24 h) or `source = 'reach'`. Past PostgREST's default 1,000-row cap, taken stock will silently undercount and oversell. The read-then-insert check is also TOCTOU under concurrent checkouts.

### Medium

4. **Integrations `POST` writes unallowlisted config and silently re-enables disabled integrations**
   `apps/storefront/app/api/store/[slug]/integrations/route.ts:24-28,164-183`
   - Untrusted `data` is spread straight into `store_integrations.config` with no field allowlist or size cap, so managers can inject arbitrary keys (e.g. `platformStk`, `darajaEnabled`, or large blobs).
   - `is_active: data.enabled ?? true` (L174) silently turns a disabled integration back on if `enabled` is omitted.
   - `GET` (L24-28) omits `.eq('is_active', true)` on `stores`.

5. **Reviews route lacks input validation and leaks DB errors**
   `apps/storefront/app/api/store/[slug]/reviews/route.ts:41-119`
   - Returns raw `error.message` (L41, L117).
   - `rating` is not validated as an integer 1-5; `product_id` is not verified to belong to `store.id`; non-string `review_body`/`title` throws on `.trim()`.
   - `getStoreCustomer(store.id).catch(() => null)` (L69) turns transient terms-read DB errors into 401 "Sign in to write a review" (inconsistent with `apps/storefront/lib/shopper-terms-logic.ts:24-29`).

6. **PayPal `create-order` leaks upstream error text**
   `apps/web/app/api/payments/paypal/create-order/route.ts:74-155`
   - Lines 122, 127, and 154 return raw PayPal response bodies and `error.message` to clients.
   - `PayPal-Request-Id` (L109) uses `Math.random()`; prefer `crypto.randomUUID()`.
   - `reference_id: orderId.slice(0, 32)` (L79) tightly couples to the current 27-char `ORD-…` format.
   - `NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'` (L74).

7. **Public `stores` query still selects `*`**
   `apps/storefront/lib/store-queries.ts:28-32`
   - Pulls `owner_id`, `org_id`, `is_pro`, and full `settings` into cached public store data.

8. **Broken `/store/[slug]/services` page**
   `apps/storefront/app/(storefront)/store/[slug]/services/page.tsx:20-22`
   - Reads `useParams<{ serviceSlug: string }>()` on a route without a `[serviceSlug]` segment, so it always fails to load a service.

### Low / architecture / hygiene

- **Layering inversion is growing:** `packages/themes/src/classic/*` now imports `StoreContext`, `delivery-zones-logic`, `guest-checkout-logic`, and `checkout-details-logic` from `apps/storefront` via `../../../../apps/storefront/...` (broader than the 6 modules listed in `docs/CLEANUP.md` §2.9). Pure logic files are easy wins to move into a package first.
- **Order numbers use `Math.random()`:** `apps/storefront/lib/orders.ts:155` generates `ORD-<ms>-<base36>` with `Math.random()`, even though `apps/storefront/app/api/store/[slug]/orders/[orderNumber]/route.ts:1` relies on it as "an unguessable capability" (and L5's comment still says "Supabase customer session"). Use `crypto.randomBytes`.
- **Checkout `idempotencyKey` has no max length:** `apps/storefront/app/api/store/[slug]/checkout/route.ts:70-72`.
- **Rate limiting & IP extraction:** `x-forwarded-for?.split(',')[0]` is copy-pasted across ~16 routes (and trusts the leftmost hop if an upstream proxy appends rather than replaces it — verify on Dokploy/Cloudflare). In `apps/storefront/app/api/store/_route-ratelimit.ts:36-39`, `sweep()` only clears expired keys once `buckets.size >= 5000`, leaving active unique keys unbounded (per instance).
- **Redundant CORS header:** `apps/storefront/app/api/store/[slug]/checkout/mpesa-code/route.ts:16-20` sets `Access-Control-Allow-Origin: '*'` even though the storefront calls it same-origin via `STORE_API`.
- **Neon move alignment:** `docs/neon-move.md` is clear and well-scoped. Making checkout/order creation transactional (finding #3) and finishing Reach shopper WorkOS auth (`docs/CLEANUP.md` §2.9b) both shrink the migration surface.
- **CI / Docker drift:** `apps/storefront/Dockerfile` is still on `node:22-alpine` while CI runs Node 24; `.github/workflows/ci.yml` still does not run `next build`.

---

## Suggested batches

1. **Payment guards + tests:** Findings #1, #2, #6.
2. **Storefront route hardening:** Findings #3, #4, #5, plus `idempotencyKey` length, `crypto.randomBytes` for order numbers, and dropping the redundant CORS header in `mpesa-code`.
3. **Cleanup / layering:** Findings #7, #8, moving pure logic imported by `packages/themes` into a shared package, and centralizing client IP extraction.
