# Post-migration cleanup

Store settings moved from `apps/web` to `apps/storefront` (served at
`app.mcloud.co.ke/org/{org}/{store}/settings`). The move works; this file lists what
it left behind, plus older problems the audit turned up.

How this was built: static scans (import graph, dependency greps, diffs) plus reading
the code. Nothing here has been deleted. **Every "unused" item below is a candidate:
verify before removing** (a grep cannot see dynamic imports, scripts, or Vercel-side
config). Each section says how.

Legend: **P0** broken or unsafe now, **P1** do soon, **P2** tidy, **P3** nice to have.
Items marked *(verified)* were checked against the code or a build; the rest are
scan results.

---

## 0. Where things live now

| Concern | Lives in |
|---|---|
| Store settings UI and its API routes (`/api/store/*` admin routes, `/api/upload`) | `apps/storefront` |
| Org hub, billing, servers, login/logout, marketing, admin | `apps/web` |
| Shared merchant logic (`plans`, `stores`, `store-data`, `logistics-data`, `picker`, `org-context`, `storefront-url`) | `packages/merchant` |
| Old-URL forwarding | `apps/web/proxy.ts` (`/org/:org/:store/settings/*` → storefront, 307) |
| Session cookie | WorkOS AuthKit, shared via `WORKOS_COOKIE_DOMAIN=.mcloud.co.ke` |

---

## 1. P0: broken or unsafe

### 1.1 Remaining `supabase.auth.getUser()` calls always return no user *(verified in code)*
`@mcloud/db/server` creates a service-role client with no Supabase session, so
`auth.getUser()` is always empty now that WorkOS is the identity provider. Any route
that gates on it returns 401 forever. Fixed already: storefront `api/store/domain`
(POST) and `api/store/[slug]/integrations` (POST). Still present:

- ~~web `api/store/[slug]/integrations` and `api/payments/mpesa/test-credentials`~~: deleted (duplicates).
- `apps/storefront/contexts/CustomerAuthContext.tsx:27,42`: this one is the **customer** auth (separate `customer-client`), probably intentional; confirm.

How to find more: `grep -rn "auth\.getUser\|auth\.getSession" apps packages`.

### 1.2 ~~`apps/web/app/api/upload/route.ts` has no auth~~ *(resolved: route and `lib/upload.ts` deleted; the storefront copy requires a session)*
`PUT /api/upload?key=...` streams any body to the R2 worker with the server secret.
Anyone can write arbitrary keys. The storefront copy now requires a session; web's
still does not. Callers in web: `lib/upload.ts` (which is itself unused, see 2.1). Delete
the route and `lib/upload.ts`, or add the same session check.

### 1.3 ~~Reflective CORS with credentials on every web `/api/*` response~~ *(fixed: `Allow-Credentials` dropped, `Vary: Origin` added; origin is still reflected, which is safe without credentials)*
`apps/web/proxy.ts` (`Access-Control-Allow-Origin: <request Origin>` +
`Allow-Credentials: true`) for every `/api/*` path except `/api/auth/*`. Any website a
signed-in merchant visits can call cookie-authenticated web APIs and read the response.
Mobile uses bearer tokens and does not need credentialed CORS. Restrict to an allow-list
(storefront + admin origins) and drop `Allow-Credentials` for bearer-only routes.

### 1.4 `createClient()` is service-role everywhere
`packages/db/src/server.ts` builds the client with `SUPABASE_SERVICE_ROLE_KEY`, so RLS
is bypassed on every server path and authorization lives only in route code. Several
routes check `owner_id`, others check `store_members`, others nothing. Not a bug by
itself; it is why 1.1 and 1.2 are dangerous. Medium-term: split `createAdminClient()`
(explicit, rare) from an RLS-respecting client for user-scoped reads.

### 1.5 Unauthenticated routes: review each
*Reviewed:* `webhooks/palpluss` (wallet top-up) **was crediting the amount in the unauthenticated body**; it now re-fetches the transaction from PalPluss and uses that status/amount (fixed). `webhooks/palpluss/reach` already re-fetched. `partner/waitlist` is gated by `x-partner-secret`. `beta/join` and `health` are public by design (rate-limited / trivial). **Fixed (2026-10-14, local branch `fix/payment-callback-verify`):** `payments/mpesa/callback` now confirms every success with Safaricom's STK Query before marking an order paid (the body, including the `CheckoutRequestID` the buyer also holds, is only a hint); `payments/mpesa/status` runs the same check so a missed callback cannot strand an order; the storefront's copy of the callback was deleted (Safaricom is registered against web); the unused `shopify/storefront` proxy was deleted. `payments/mpesa/status` itself stays public: it takes an unguessable order number and returns only status and the receipt code the buyer already sees. Still open: a rate-limit rule on `/api/store/*/orders/*` (Cloudflare dashboard; the connector is read-only) and a live STK test.
Original scan:
Routes under `apps/web/app/api` with no session / signature / secret reference in the
file (scan result, may be false positives where the check is in a helper):
`shopify/storefront`, `health`, `partner/waitlist`, `webhooks/palpluss`,
`webhooks/palpluss/reach`, `payments/mpesa/callback`, `payments/mpesa/status`,
`beta/join`. Webhooks should verify a signature or shared secret; `mpesa/status` should
at least require the checkout id. Also review the storefront
`api/store/[slug]/integrations` **GET**, which is public by design (returns non-secret
flags) but also returns arbitrary non-secret config fields.

### 1.7 API route audit *(heuristic scan + manual read of the risky ones)*
99 API route files (web 69, storefront 30). By how each authenticates:

| Kind | Count | Notes |
|---|---|---|
| Mobile bearer (`requireMobileUser` + `requireStoreAccess`/`canManage`) | ~37 | Good pattern: one shared helper, store access checked per route. |
| WorkOS session + membership (settings API, org, account) | ~25 | Fine. Admin routes (`admin/*`, `docs`) each re-implement the `users.role === 'admin'` check by hand (4 copies): extract `requireAdmin()`. |
| Partner secret / cron secret | 5 | `requirePartnerSecret` fails closed. |
| Public by design (store info, gallery, delivery zones, products, services, health) | ~10 | No cache headers (see perf notes). |
| Customer-session (shopper) | account, wishlist, reviews | `account` correctly scopes to the verified customer. |
| Unauthenticated money paths (checkout, mpesa, paypal, donate, webhooks) | ~17 | See below. |

**Findings, highest first:**

1. ~~**Payment amounts are not tied to the order**~~ **fixed** (see `docs/payments.md`): stk-push, create-order and capture-order now work from the stored order; the Daraja callback and PayPal capture refuse underpayment; orders are looked up by store + order number (previously by `id`, which the client never sent). Shared rules in `packages/merchant/src/payments.ts` with tests. **Verify a live STK and PayPal payment after deploying.** Original finding:
   - `api/store/[slug]/payments/mpesa/stk-push` (and web's copy) takes `orderId` and `amount` from the request body, never checks the order belongs to the store, and never compares `amount` to `orders.total`. The Daraja callback then sets the order `paid` from `CheckoutRequestID` alone without comparing the paid amount to the total. A buyer can place a large order and pay KES 1 for it. The same route lets anyone send STK prompts for any amount to any phone using the merchant's shortcode.
   - `payments/paypal/create-order` prices the PayPal order from client-sent `items[].price` / `totalKES`; `capture-order` marks the order `paid` without comparing the captured amount to the order total. It is also a state-changing **GET**.
   - `checkout/route.ts` is correct (it recomputes every price server-side). Fix: have stk-push and create-order load the order by id **and** store, use `orders.total`, reject non-pending orders; have both settlement paths compare paid vs total before marking `paid`.
2. ~~**`apps/storefront/app/api/upload` lets any signed-in user write any R2 key.**~~ **fixed**: keys must be `<bucket>/<storeId>/…`, the caller must manage that store, raster images only, 5 MB max (`lib/upload-key.ts`, tested). The editor image picker and gallery previously wrote to store-less keys (`store-assets/theme/…`, `__storeId__/…`), shared across tenants; both now include the store id. Original finding: It checks a session only: no store membership, no key namespace (`stores/{id}/…`), no size or content-type limit. Any merchant can overwrite another store's logo or product images. Fix: require `?store=` plus `requireStoreAccess`, and prefix and validate the key server-side.
3. **`payments/mpesa/test-credentials`**: now a `member` route (store owners and admins only) that tests against `DARAJA_ENV`, like real payments, and can use the saved keys (it always called the sandbox, so live keys failed). Still not rate-limited.
4. **Unscoped `mpesa/status`, open `shopify/storefront` proxy**: see 1.5.
5. ~~**No uniform shape.**~~ **Partly done:** every route now declares a `@route-kind` that a test checks against the gate it calls (`docs/api.md`); the four copy-pasted admin checks are `requireAdmin()`. Error shapes, validation (no schema library yet) and rate limiting are still per-route.
6. **`/api/docs` wrote with the browser (anon-key) client.** Fixed to use the service-role client behind `requireAdmin()`. **Check RLS on `docs_pages`:** if anon could write there, anyone with the public key could edit the docs.
7. **`store/[slug]/integrations` GET** exposed every non-secret config field to anonymous callers (denylist). It now returns an allowlist to shoppers and the full non-secret view to store managers (`lib/integration-public.ts`).
8. Checkout still calls `pesapal` and `intasend` endpoints that do not exist.

### 1.6 Production env has Auth0 secrets
`apps/web/.env.local` (pulled from Vercel) still contains `AUTH0_*`. Remove from the
Vercel projects once the provider is gone (see 4.1). `.env*` is gitignored, so this is a
hygiene item, not a leak, but check no copy exists in git history:
`git log --all -S"AUTH0_CLIENT_SECRET" --oneline`.

---

## 2. P1: dead code left by the move

### 2.1 ~~Unreferenced files in `apps/web`~~ *(done: removed `picker-client`, `auth/actions`, `feature-steps`, `login-form`, `logout-button`, `page-loading`, `store-carousel`, `upsell`, `support/ticket-list`, `playful-todolist`, `use-blog`, `lib/{auth/intent,beta-email,liquid,payment-config,pro-gate}`; kept `theme-provider`/`theme-color-sync` (used by the root layout); the `scripts/verify-*` manual scripts remain)* — original list:
Not imported by anything in the app (entry files, tests and framework files excluded):

```
app/(merchant)/org/pick/picker-client.tsx      (page may be a route.ts redirect now)
app/auth/actions.ts
app/types/database.ts, app/types/global.d.ts, types/*.d.ts   (check tsconfig includes)
components/feature-steps.tsx   login-form.tsx   logout-button.tsx
components/page-loading.tsx    store-carousel.tsx   theme-color-sync.tsx
components/theme-provider.tsx  upsell.tsx (only a storefront file mentions it)
components/support/ticket-list.tsx
components/animate-ui/components/community/playful-todolist.tsx
hooks/use-blog.ts   lib/auth/intent.ts   lib/beta-email.ts   lib/liquid.ts
lib/payment-config.ts   lib/pro-gate.ts   lib/upload.ts
scripts/verify-google-jwt.ts   scripts/verify-google-play.ts   (manual scripts, keep if used)
```
Verify: for each, `grep -rn "<name>" apps packages` (also check `next.config`, scripts,
docs). Delete in batches and run `tsc --noEmit` + a web build after each batch.

### 2.2 ~~Unreferenced files in `apps/storefront`~~ *(done: removed `Storefront`, `blog`, `StoreSettingsAppearance`, `blog/{list-shell,post-shell,list-inner,post-inner}`. **Kept** `MdxContent` and `animate-ui/.../buttons/copy`: `packages/themes` imports them by relative path, see 2.9. `appearance-settings` was later removed too: Appearance became the Brand page (logo, icon) plus the Editor.)* — original list:
```
components/MdxContent.tsx   components/animate-ui/components/buttons/copy.tsx
components/store/Storefront.tsx   components/store/blog.tsx
components/store/blog/{list-shell,post-shell}.tsx
components/store/StoreSettingsAppearance.tsx   (moved from web; nothing imports it)
```
`StoreSettingsAppearance` imports `appearance-settings`; if both are unused the settings
`appearance` page uses something else. Check before deleting either.

### 2.3 / 2.4 ~~web org layout queries; dead `x-inject-owner-banner`~~
Done: web's org layout no longer calls `getPickerData()` or provides the context, and the storefront store layout no longer injects HTML from the `x-inject-owner-banner` request header (it was unauthenticated input rendered with `dangerouslySetInnerHTML`). `components/owner-banner.ts` deleted.

### 2.5 Duplicate API routes between the apps
Both apps carry copies of:

| Route | Status |
|---|---|
| `api/store/[slug]/integrations` | **done**: web's copy deleted |
| `api/payments/{mpesa/{callback,status,stk-push},paypal/{capture-order,create-order}}` (web) vs `api/store/[slug]/payments/*` (storefront) | identical *(verified)* |
| `api/payments/mpesa/test-credentials` | **done**: web's copy deleted |

For the payments pair, decide which side owns them. Callers and external config point at
web today: the Daraja callback URL is hard-coded in both copies as
`https://mcloud.co.ke/api/payments/mpesa/callback`, and PayPal's `return_url` is built
from `appUrl`. Do not delete web's copies until those external registrations are moved
and a payment has been tested end to end in production.

### 2.10 Reach WorkOS buyer path *(new, 2026-11)*
Reach shoppers now sign in with Supabase and use `/api/mobile/reach/shop/*`. The WorkOS buyer routes (`reach/confirm-buyer`,
`reach/orders`, `reach/orders/[orderId]`) and the WorkOS branch of `requireMobileUserOrShopper` remain for old app builds.
Remove them, and `reach_users` rows with role `buyer`, once analytics show no old builds checking out. Linked buyers keep
their history via `reach_shoppers.legacy_user_id`, so it must stay.

### 2.6 Duplicate libraries
`apps/storefront/lib/merchant/{stores,store-managers}.ts` are older copies
that have already **diverged** from `packages/merchant/src/stores.ts` and
`apps/web/lib/merchant/store-managers.ts` *(verified: files differ)*. (`send-push` is done:
both apps use `@mcloud/merchant/send-push`.) Behaviour
now depends on which app handles the request. Consolidate into `@mcloud/merchant`
(the storefront ones are used by the mpesa callback and mpesa-code checkout routes). Also
`apps/web/lib/liquid.ts` vs `packages/liquid`; `apps/web/app/api/upload` vs the storefront one.

### 2.9 `packages/themes` imports from `apps/storefront` *(new)*
`packages/themes/src/classic/{ProductDetailPage,CheckoutPage,ServiceDetailsPage,ProductsPage,ReviewsSection,CartPage}.tsx` import `MdxContent`, `WishlistButton`, `CopyButton`, `CartContext`, `CustomerAuthContext` and `lib/currency` from `apps/storefront` with `../../../../apps/storefront/...`. A package depending on an app inverts the layering and is why 2.2's "unused" scan was wrong for two files. Move those modules into `packages/themes` (or a new shared package) and import them normally.

### 2.7 Duplicate stylesheet
`apps/storefront/app/(merchant)/globals.css` is a ~1000-line copy of
`apps/web/app/globals.css`. Move the shared tokens into a package (for example
`packages/ui/src/theme.css`) and `@import` it from both. Until then, token changes must
be made twice. Also copied: the no-flash theme script and font setup in the root layouts.

### 2.8 ~~Unused dependencies~~ *(done, verified with a repo-wide scan, `tsc` and both production builds; `react-icons` was kept because the storefront uses it. Caveat found: a scan scoped to one app wrongly flags deps used by another, so scan the whole repo.)* — original list:
`apps/web`: `@auth0/nextjs-auth0`, `@codemirror/lang-markdown`, `@uiw/react-codemirror`,
`@uiw/react-md-editor`, `react-markdown`, `react-dropzone`, `@mcloud/verticals`,
`@ngrok/ngrok`, `@playwright/test`, `@supabase/ssr`, `class-variance-authority`, `clsx`,
`tailwind-merge`, `sonner`, `ed25519-keygen`, `ssh2`, `firebase`, `glob`,
`intasend-node`, `liquidjs`, `remark`, `remark-gfm`, `remark-html`, `ua-parser-js`,
`web-push`, `tw-animate-css`, `standard-version`, all `@radix-ui/*` (the same ones are
dependencies of `@mcloud/ui`, which is where they belong).
`apps/storefront`: `clsx`, `tailwind-merge`, `dotenv`, `googleapis`.
Root `package.json`: `pg`, `pg-copy-streams`, `react-icons`, `@types/ssh2`.

Caveats: `ssh2` / `ed25519-keygen` may be loaded dynamically by `lib/ssh-keygen.ts` and
`lib/upcloud.ts`; `typescript` and `react-dom` showed up only because they are tooling /
peer deps; `firebase` and `web-push` may be used by `api/mobile/*`. Check with
`grep -rn "<pkg>" apps packages scripts`, remove one at a time, run `npm install` and
the builds. Also apply `npm dedupe` afterwards.

---

## 3. P1: infrastructure and config

### 3.1 ~~Storefront `Dockerfile` copies the wrong static assets~~ *(fixed: correct static path; both Dockerfiles now copy every workspace manifest for `npm ci`. Not build-tested; Dockerfiles still use Node 22 while CI uses 24.)*
Line 25 copies `apps/web/.next/static` into the storefront image; it should be
`apps/storefront/.next/static`. The deps stage also copies only
`apps/storefront/package.json` while the lockfile spans all workspaces. `npm ci` will
likely fail; copy all workspace manifests or use `turbo prune`. `public/` now exists
(logos) so line 26 stops being a no-op. Still unused (Vercel deploys), so low urgency, but
it will bite when Dokploy happens.

### 3.2 ~~Cloudflare leftovers~~ *(done: `wrangler.jsonc` removed; the dependencies were already gone)*
Original:
`apps/web/wrangler.jsonc` (OpenNext / Workers) and `.open-next` references: both apps
deploy to Vercel. Remove the file and any `@opennextjs/cloudflare` / `wrangler`
dependencies and scripts if unused.

### 3.3 `turbo.json`
- ~~No `test` task~~ added (`test`, `typecheck` tasks and per-package scripts).
- Build `env` list is long and partly stale (`APP_BASE_URL`, `API_BASE_URL`,
  `TRADING_VERCEL_*`, `DESKTOP_*`); prune to what each app reads, then split per-app
  using package-level `turbo.json` so a change to a web-only var does not invalidate the
  storefront cache. Remember `NEXT_PUBLIC_*` variables are inlined at build time:
  changing one needs a redeploy.
- ~~`lint` `dependsOn`~~ removed. Dead env names (`APP_BASE_URL`, `API_BASE_URL`, `DESKTOP_*`, `GOOGLE_CLIENT_*`, `DOCS_ADMIN_PASSPHRASE`, `PALPLUSS_API_TOKEN`, `PAYSTACK_SECRET_KEY`, `UPCLOUD_API_KEY`, `AUTH0_*`) pruned; per-app env split still open.
- Per AGENTS.md, read the installed turbo docs before editing.

### 3.4 ~~Lint is broken in both apps~~ *(fixed: subpath imports fixed, ESLint pinned to 9 because ESLint 10 breaks `eslint-plugin-react`, storefront got a config and `eslint` script. 0 errors; ~400 warnings remain as the baseline: `no-explicit-any`, new React-compiler hook rules, `@ts-ignore`. Tighten them to errors as they are cleared.)* — original:
- Web: `eslint.config.mjs` imports `eslint-config-next/core-web-vitals.js`, which the
  installed version no longer exports (`ERR_PACKAGE_PATH_NOT_EXPORTED`).
- Storefront: script is `next lint`, which Next 16 removed, and there is no ESLint config.
Fix both (flat config with `eslint-config-next`), then add `lint` to CI.

### 3.5 ~~No CI except `android-build.yml`~~ *(partly done: `.github/workflows/ci.yml` runs `typecheck lint test` on PRs and main. It does not run `next build` (needs env vars + fonts); add that once self-hosted fonts or dummy envs exist.)*
Original:
Add a workflow running, on PRs: `npm ci`, `turbo run build` (with dummy envs and a font
stub or network access), `tsc --noEmit` for each app, and `node --test` for the unit
tests. Today nothing verifies a PR. Note `next build` fetches Google Fonts for both root
layouts; CI needs network or self-hosted fonts (`next/font/local`).

### 3.6 ~~Failing unit tests~~ *(fixed: `scripts/run-tests.mjs` + `scripts/ts-resolve.mjs` run every `*.test.ts` per workspace via `npm test`; 7 stale tests updated to current product behaviour (services section, NGO seed, hero image toolbar, empty all-products, nav). `turbo run test` is green.)* — original:
`packages/merchant/src/seed-pages.test.ts`, `apps/storefront/lib/theme-schema.test.ts`
and `content-draft.test.ts` fail under plain `node --test` because of extensionless
imports (and `@mcloud/verticals` has extensionless internal imports). Either use explicit
`.ts` imports everywhere tests load, or run tests through `tsx`/`vitest`. Tests whose paths
contain `[...]` or `(...)` must be run with `node ./path/to/file.ts`, since the runner
treats brackets as globs. All 32 editor/actions tests pass.

### 3.8 Uploads: private B2 bucket behind a temporary proxy *(new, 2026-11-19; revisit ~2026-11-24)*
R2 was cut off, so merchant uploads moved to Backblaze B2. The bucket is **private** for now
(making it public needs account access we don't have yet), so images are served through
`apps/storefront/app/api/media/[...key]` and saved as `https://app.mcloud.co.ke/api/media/<key>`.
Keys are unique per upload, so responses are cached for a year at the CDN.
- When the bucket can be public: set `B2_PUBLIC_URL` (storefront) so new uploads link to B2
  directly. Keep `/api/media` for URLs already saved, or rewrite those rows and then delete it.
- Or keep it private on purpose and gate draft-product images in `/api/media` (see `docs/architecture.md` § Uploads).
- Old R2 URLs (`pub-….r2.dev`) were left in the rows; public pages drop them and settings asks
  for a re-upload (`@mcloud/merchant/retired-images`). Once none are left
  (`select … where images::text like '%r2.dev%'`), delete that handling.

### 3.7 Vercel project settings (outside the repo)
- Domains on the `mcloud` (storefront) project include `shop.mcloud.co.ke`,
  `locdessence.com`, `locdessence.shop`: confirm each is intended. `shop.mcloud.co.ke`
  is documented as a must-keep live origin; decide when it can redirect to `app.`.
- Preview deployments have `ssoProtection` on the storefront project, so previews of
  `/org/*` need login to Vercel plus WorkOS. Add the preview URL pattern to WorkOS
  redirect URIs if you test auth there.
- Env var checklist: `apps/storefront/ENV.md`. Re-check after Auth0 removal.
- After the redirect has run clean for a while: change the 307s to 308s in
  `apps/web/proxy.ts` (`STORE_SETTINGS_RE` rule and `storefrontRedirect`). 308s are cached
  by browsers, so only flip once every mapping is correct.

---

## 4. P1: removing Auth0

**Done in code:** `providers/auth0.ts`, the `@auth0/nextjs-auth0` dependencies, `AUTH0_*` in `turbo.json`, and Auth0 wording in comments. **Still open:** the one-time migration scripts (keep until migration is confirmed), the `ensureLinked()` / `auth0|` identity mapping (needs the unlinked-user count from production), and removing `AUTH0_*` from the Vercel projects and `apps/web/.env.local`.


Auth0 is no longer the active provider (`packages/auth/src/index.ts` exports WorkOS).
References to remove:

- `packages/auth`: `src/providers/auth0.ts`, the `@auth0/nextjs-auth0` dependency in
  `package.json`, the Auth0 mentions in `index.ts`, `server.ts`, `types.ts`, `callback.ts`,
  `routes.ts`.
- `apps/web`: `package.json` dependency; `app/api/account/route.ts`,
  `app/api/docs/route.ts`, `app/api/mobile/notes/route.ts`, `app/auth/layout.tsx`,
  `components/auth-loading.tsx`, `public/sw.js` (comments / checks);
  `scripts/migrate-users-to-workos.mjs` and `scripts/link-workos-externalids.mjs`
  once migration is confirmed complete.
- ~~Settings account page copy "managed by Auth0"~~: reworded.
- `turbo.json` env: `AUTH0_*`.
- **Identity continuity.** `mapUser()` prefers the WorkOS `externalId` (the old
  `auth0|...` id) as `AuthUser.id`. Do not delete the Auth0 id mapping, or
  `ensureLinked()` in `packages/auth/src/providers/workos.ts`, until every active user is
  linked, otherwise foreign keys keyed on `auth0|...` stop matching. Count remaining
  unlinked users before removing: users in WorkOS without `externalId`.
- `ensureLinked()` now caches "no legacy row" for an hour per instance. After migration,
  delete the function and its call sites entirely.

---

## 5. P2: naming, comments, docs

- `shop.mcloud.co.ke` and `menengai.cloud` still appear in comments: `apps/web/proxy.ts`
  (around lines 217 and 221), `apps/storefront/proxy.ts` (line ~176),
  `apps/storefront/lib/host.ts` (header comment and `PLATFORM_APEX_DOMAINS` doc),
  `packages/merchant/src/storefront-url.ts` (intentional history, keep). The `apex` list
  comment about "migrating" is stale.
- `apps/web/CHANGELOG.md` is generated; leave.
- `docs/superpowers/**` plans reference `apps/web/app/(merchant)/org/.../settings/...`
  paths that no longer exist. Historical; add a note at the top of the ones still in use
  or move to an `archive/` folder.
- `README.md` and `AGENTS.md`: add a short architecture note (table in section 0) and the
  rule "settings code lives in storefront; shared logic in `@mcloud/merchant`".
- `[storeSlug]` / "store" vs "site" copy: see the merchant-vertical plan; not part of this.
- Rename `apps/storefront/app/(merchant)` route group comments/readme so it is clear it is
  the merchant (signed-in) surface and `(storefront)` is the public surface.
- `apps/web/components/mcloud-nwlt].png`: stray filename with a bracket; rename or delete.
- `apps/storefront/lib/host.ts`: `PLATFORM_APEX_DOMAINS` is duplicated in
  `apps/web/proxy.ts`. Put it in `@mcloud/merchant` (or `@mcloud/config`).

---

## 6. P2: performance follow-ups

Already done on main: auth pass skipped for static files and cookie-less requests,
`headers()` removed from web's root layout, marketing pages static (`mc_li` hint cookie),
wallet poll slowed to 5 minutes with focus refresh, `ensureLinked` negative cache,
storefront proxy lookup cache. Remaining ideas, in order of expected payoff:

1. ~~Section 2.3 (web org layout queries)~~ done; next, removing per-request `getSession()` from
   layouts that only need "is there a session".
2. ~~Public store pages cached at the edge~~ done, see [caching.md](caching.md). Still open there:
   the proxy runs for every request (including cached pages), and writes are invalidated
   from code, not from the database.
3. ~~`/docs` is dynamic only because of `cookies()` and `searchParams`~~ done: `/docs`,
   `/docs/[slug]` and `/docs/guides/[slug]` are static/ISR (see [caching.md](caching.md)).
4. The wallet pill could read the balance from the layout's data instead of polling at
   all, or use a visible-tab-only SSE.
5. Re-measure after each deploy: Vercel Observability → middleware and function Active CPU
   by route; compare before and after. Expect middleware CPU to fall for anonymous traffic.
6. Check the `mc_li` hint cookie behaviour after logout on a long-lived tab; it clears on
   the next proxy request.
7. The storefront proxy still queries Supabase on every cache miss for custom-domain
   resolution; the 60 s cache is per instance. A shared cache (Vercel Runtime Cache or
   KV) would raise the hit rate. Negative results are cached too, so a brand-new custom
   domain can take up to a minute to resolve.

---

## 7. P2: product and platform decisions still open

- **Slug conflicts.** New stores cannot use reserved slugs (`org`, `api`, `auth`, ...),
  but existing stores might already: `select slug from stores where slug in (...)` using
  `RESERVED_STORE_SLUGS` in `packages/merchant/src/slug.ts`. Any hit is unreachable at
  `app.mcloud.co.ke/{slug}`. (Checked 2026-10-13 after adding `start`, `login`, `signup`, `moving`,
  `pricing`, `logout`: no existing store uses any reserved slug.)
- **Mobile.** The app is native (Expo), not a TWA. `openOnWeb()` mints a handoff URL on
  the web origin; the web proxy then forwards settings paths to the storefront, and the
  shared cookie domain carries the session across. No mobile change is needed. Retest
  the handoff once: it relies on `WORKOS_COOKIE_DOMAIN` being set on **web**, because web
  writes the cookie during `/auth/handoff`. The comments in `src/lib/config.ts` still say
  web hosts "the deep-link targets"; settings now redirect.
- **Cookie hygiene.** Cookies set before `WORKOS_COOKIE_DOMAIN` existed are host-only and
  can coexist with the shared one. If users report "logged out on one app", have them sign
  out or clear site cookies. Consider setting an explicit expiry/clean-up on logout for
  both host-only and domain cookies.
- **`spiritb.uk`.** A separate project shares the cookie password with web and the
  storefront. Cookies cannot be shared across registrable domains, so confirm what it
  needs the password for (sealing a session another app opens?). If it only authenticates
  and returns, it does not need the password. One secret in three projects widens the
  blast radius.
- **`/org` hub on web vs settings on storefront** means two origins for one product.
  Cross-origin links use `webUrl()` (storefront → web) and `storeSettingsUrl()` (web →
  storefront). Longer term, consider serving the whole merchant area from one app, or a
  single origin via rewrites, to remove `webAppOrigin()` and the two helpers.
- **Storefront domain move.** Checklist in [storefront-domain-move.md](storefront-domain-move.md).
- ~~**Pricing copy drift.**~~ **resolved**: the web home pricing (`apps/web/components/home-storefront-data.ts`) and
  the storefront marketing page both build their prices and limits from `PLAN_LIMITS` / `PLAN_PRICE_KES` in
  `packages/merchant/src/plans.ts`; no hard-coded 1,499 / 2,999 remains.
- **Org creation is duplicated.** `createOrgForUser` (`@mcloud/merchant/stores`, used by storefront `/start`)
  and web's `completeOnboarding` + `uniqueOrgSlug` do the same thing. Point web at the package function.
- **TypeScript 6 / Next 16 / Tailwind 4 upgrades** are in flight; keep `tsc --noEmit` in CI.

---

## 8. Suggested order of work

1. P0 items: 1.2 (web upload), 1.3 (CORS), 1.1 leftovers, then 1.5 review.
2. ~~Delete duplicates with no external wiring~~ (done: integrations, test-credentials, upload).
3. Auth0 removal (section 4), after counting unlinked users.
4. Orphan files (2.1, 2.2) in small batches; unused deps (2.8) one at a time.
5. Simplify web's org layout (2.3). Consolidate `lib/merchant` duplicates (2.6).
6. CI, lint, tests (3.4 to 3.6) so later cleanups are safe.
7. Dockerfile and Cloudflare leftovers; stylesheet dedupe; comment/doc updates.
8. Flip 307 → 308 after a clean observation period.

For each batch: `npx tsc --noEmit` in `apps/web` and `apps/storefront`, the builds
(`npx next build --webpack` in each; fonts need network), the unit tests, and a manual
pass: sign in, open settings, save a setting, upload an image, add a domain, open the
org hub from settings and back.

---

## 9. Session log: what the first cleanup pass changed

Security: CORS credentials dropped; PalPluss wallet webhook re-verifies with PalPluss; payment routes priced and
verified from the stored order (§1.7); upload scoped to the store; integrations GET allowlisted; `/api/docs` uses
the right client; admin routes share `requireAdmin()`; every API route declares and is checked against a kind.

Hygiene: ~25 orphan files and ~50 unused dependencies removed; Auth0 code and deps removed; lint repaired (ESLint 9);
CI added; tests runnable (`npm test`) and 7 stale tests updated; Dockerfiles fixed; `wrangler.jsonc` removed;
dead `turbo.json` env names pruned; service worker disabled in dev.

Performance: store layout/metadata/home share one store, theme and subscription query per request; featured
products query fixed (`collections!inner`); view counting moved to `after()` and skips previews; `images.remotePatterns`
no longer allows every https host.

Docs: README, `docs/{architecture,api,payments,environment}.md`, package READMEs, a manifest-sync test, AGENTS.md.

Still open, in rough priority: verify payments in production (§1.7 and `docs/payments.md`); `use cache` + tag
invalidation for public store pages (then CDN caching for the public read routes, which are `no-store` today); move the
remaining store pages (`products`, `blog`, `services`, `p/[pageSlug]`) onto `lib/store-queries.ts`; `packages/themes` →
`apps/storefront` imports (§2.9); consolidate duplicated payment routes and `lib/merchant/*` (§2.5–2.6);
shared stylesheet (§2.7); schema validation for route input; narrow `no-explicit-any` warnings; remove `AUTH0_*` from
Vercel; mpesa/status, shopify proxy and the unsigned Daraja callback (§1.5).

### 9.1 Plans: one source of truth, Google Play billing removed

`stores.is_pro` and the latest `store_subscriptions` row disagreed (Play cron could revoke a store with another active
plan, "latest row" ignored status, admin grant overwrote the newest row, `is_pro` could not tell hobby from pro). Now
`resolvePlan()` picks the best active, unexpired row and every reader goes through it (`docs/architecture.md`, "Plans and
billing"). Removed: the Play reconcile cron, Play verification code, SKU helpers, `expo-iap` and the in-app purchase UI
(the mobile upgrade sheet now opens org Billing on the web), `GOOGLE_PLAY_*` env.

Follow-ups: (1) **existing Google Play subscribers keep Pro only until their stored `period_end`**; renewals are no longer
tracked, so migrate or comp them; list them with `select store_id, period_end from store_subscriptions where provider =
'google_play' and status = 'active'`. (2) Check the Vercel dashboard for a cron entry pointing at the deleted
`/api/cron/reconcile-subscriptions` and remove it (it is not in `vercel.json`). (3) Wallet-paid plans have no expiry job;
`resolvePlan` treats a row past `period_end` as lapsed, but rows stay `status = 'active'`; confirm `purchase_store_plan`
renews or expires them. (4) Delete the `subscribe` stub once old app builds are gone. (5) The mobile changes were not type
checked here (no `node_modules` in the mobile app); run `npx tsc --noEmit` in `~/mcloud-mobile`.

### 9.2 Database access is server-only (security, in progress)

Found via the Supabase connection: eight tables had `*_allow_all_temp` policies (ALL, public, `true`), four tables had RLS off,
and every `public` function (including the SECURITY DEFINER `adjust_org_wallet`) was executable with the anon key, so anyone
holding the public key could read and write users (including `role`), stores, orders, org membership, subscriptions and wallets.
The admin pages and the settings screens (products, services, orders, blog, appearance) were querying Supabase from the
browser and depended on those policies.

**State checked against production on 2026-10-14:** the lockdown is in effect. Every public table has RLS on; `anon` and `authenticated` hold **zero** table grants; neither can execute any SECURITY DEFINER function; only 8 policies remain. The `20261012*` migrations are not in `supabase_migrations` (they were applied some other way), so do not re-run them blindly; the migration files document intent, the database is the truth. Since then: the `bill-servers-every-10-min` cron job reads its bearer token from Vault (`bill_servers_cron_token`) instead of carrying it in the command (2026-10-23). **Fixed 2026-10-23:** the `bill-servers` function used to compare the token to its own `CRON_SECRET` edge secret, which no longer matched, so every run since at least that morning returned 401 and hourly billing did not run (no servers exist yet, so nothing went unbilled). The function also accepted `Bearer undefined` once the secret was deleted. Vault is now the only copy: `check_bill_servers_token(text)` (migration `20261023c_bill_servers_token_check.sql`) compares the caller's token to `bill_servers_cron_token` inside Postgres and fails closed, and the function reads the UpCloud key through `get_upcloud_api_key()` (Vault secret `UPCLOUD_API_KEY`). Both are `SECURITY DEFINER`, executable by `service_role` only. The function has no edge secrets of its own for this (deployed as version 6; its source is not in the repo). Verified: a real token gets 200, `Bearer undefined` gets 401. To rotate the cron token, update the one Vault secret; there is no second copy and no 401 window. **Still open:** the UpCloud suspend path is untested because no servers exist; `apps/web/lib/upcloud.ts` still reads `UPCLOUD_API_TOKEN` from the Vercel env, so the key lives in two places until web moves too; and the legacy Supabase-Auth password forms in `apps/web`.

Code done: admin pages and the docs page use the server client; the five settings screens call server actions in
`apps/storefront/lib/admin/*` (authorized per store, scoped by `store_id`, plan limits and blog gating now enforced; appearance
reuses the validating `updateStoreTheme`); a guard test pins browser-client importers. **Database migrations written, NOT applied:**
`migrations/20261012_lock_down_privileged_functions_and_wallet_tables.sql` (apply any time) and
`migrations/20261012b_server_only_database_access.sql` (apply only after this code is deployed). Also: delete or replace the legacy Supabase-Auth password forms in `apps/web`, and remove `POST /api/mobile/upload` if nothing uses it (any signed-in user can write to any path in an allowed bucket, with overwrite).

## Open items (2026-10-14)

Written at the end of a long session so the next one can pick up cold. Ordered: do first, broken or
dead, infrastructure, other repos. Tick items off (or delete them) as they are done.

### Do first, after the next deploy

- [ ] **Verify the checkout on a custom domain.** Open `https://locdessence.com/checkout` with something in
  the cart: the three delivery zones (Kisumu 400, Nairobi 380, Nakuru 345) and the M-PESA paybill must show,
  and no zone should be preselected. The cause was `NEXT_PUBLIC_API_BASE_URL` being an absolute storefront
  URL in production (cross-origin, no CORS; payment calls aimed at routes only web has). The code no longer
  reads it (`lib/api-base.ts`, pinned by `api-origin.test.ts`). Verified in the built bundle, **not** in a
  real browser.
- [ ] **Delete `NEXT_PUBLIC_API_BASE_URL` from the storefront Vercel project** once the above is confirmed.
  Leave it on web: web's own client code still uses its relative `/api`.
- [ ] **Check the cache purge works.** `REVALIDATE_SECRET` was set (sensitive, production + preview) on both
  Vercel projects on 2026-10-14, and only takes effect on the next deploy of each. Test: edit a product via
  the mobile app or web, and the public page should change at once rather than within the hour.
- [ ] **Browser-check the new order page** (`/store/[slug]/orders/[orderNumber]`): anonymous shows the basic
  view and a sign-in prompt, signed-in owner shows delivery details, and sign-in returns to the order.
  Verified at API and HTML level only.
- [ ] **Try Reach sign-up with a brand-new account.** It was broken for every new user (role `'customer'` vs
  the `'user'` the checks required); the rewritten `confirm-buyer` and `reach_confirm_vendor` should fix it.

### Broken or dead

- **Pesapal and IntaSend are dead in the checkout.** It calls `/payments/pesapal/create-order` and
  `/payments/intasend/create-order`, which exist in neither app (web has only `mpesa` and `paypal`). The
  integration flags, theme props and checkout handlers remain. Build them or remove all of it.
- **`locd26` has a stand-in Pro grant.** Pro until 2026-11-14 via a `provider = 'wallet'`, amount 0 row,
  written directly in SQL because the admin route could not insert `'admin'`. The constraint now allows it
  and the route checks its writes; re-grant through the admin screen and delete the stand-in row
  (`store_subscriptions.id = 5afa9344-53c6-4c0a-b8ac-40336b8d7aee`) if you want the record to be honest.
- **Orders that are `pending` but `fulfilled`** (21 of 47 at last count). Merchants mark manual M-PESA orders
  fulfilled before anyone confirms the payment. The order page says "Awaiting payment confirmation" for
  them. Decide whether manual-code orders need an explicit "confirm payment" step.
- **Shop stores have no contact email setting.** The checkout's "don't see your area?" line uses
  `settings.contact.email` (NGO vertical only) or the store's WhatsApp link, else plain text. `locd26` has
  neither, so it shows plain text. Add the field to the shop settings, or fill WhatsApp in social settings.
- **PayPal return URLs (storefront copy of `capture-order`) redirect to root paths** (`/cart?...`,
  `/orders/...`) that the platform host reads as a store slug. Providers call web's copy, so it is latent;
  fix when the two copies are reconciled (section 2.5).
- **The order status endpoint has no rate limit.** Order numbers are unguessable and the anonymous view is
  non-identifying, but a limit would stop scraping. A Cloudflare rate-limit rule on
  `/api/store/*/orders/*` is the cheap way.
- **The storefront proxy still runs on every request,** including cached pages (custom-domain lookup and
  redirect need it). Cheap, not free; see `docs/caching.md`.
- **Cache purge is invalidated from application code,** not from the database. A trigger that calls the
  purge endpoint would also catch manual SQL, mobile writes and anything forgotten. Needs a migration and
  the shared secret. Not wired: new reviews and stock changes from orders (they show within the hour).

### Reach

- Done 2026-10-15 (code, **migration not yet applied**): stores are Reach vendors; owners list their store and
  manage store keys from the dashboard. See [reach.md](reach.md). Still open: Reach orders do not appear in a
  store's own Orders tab; Munch Hub is still a hand-linked legacy vendor; the rebrand; `reach_users`-style
  tests for the mobile routes (none exist).

- Done 2026-10-14: `reach_users` created and backfilled, `/api/mobile/me`, `confirm-buyer` and
  `reach_confirm_vendor` use it, and no `rch-` value remains in `users.role`. The mobile app is unchanged
  (`apps/web/lib/reach-role.ts` maps back to `rch-customer` / `rch-vendor`).
- One Reach role per account (`reach_users.user_id` is the key): an account cannot be both buyer and
  vendor, as before. A platform admin can now also be a vendor.
- `reach_vendor_members.user_id` has a unique FK to `users`; deleting a user cascades to `reach_users`.

### Nuru

- [ ] **Delete mcloud's Nuru code** (`apps/web/app/api/mobile/{notes,chat}`, `nuru_*` tables, storage bucket) once
  the new Nuru mobile app ships; ported to `apps/nuru/lib/ai/`.

### Infrastructure (Cloudflare)

Cloudflare proxies `mcloud.co.ke` and `spiritb.uk` (orange cloud). The connector available to Claude is
**read-only**; to have it apply rules it needs WAF edit permission on those zones.

- [ ] **Check the zones' custom rules.** A "block if country is not KE" rule was applied and then dropped
  (it would have blocked Vercel's US functions calling `/api/partner/*` and `/api/revalidate`, payment
  webhooks, certificate renewals via `/.well-known/`, and uptime monitors). Confirm it is gone.
- [ ] **Raise minimum TLS from 1.0 to 1.2** on both zones.
- [ ] Replacement for the foreign scanner traffic, one rule per zone, action **Managed Challenge**:
  `(ip.src.country in {"BE" "FR" "NL" "AU" "KR" "IN" "US" "DE" "PL"}) and not starts_with(http.request.uri.path, "/api/") and not starts_with(http.request.uri.path, "/.well-known/") and not cf.client.bot`.
  Optionally block `http.user_agent contains "curl/"` outside `/api/`. The 2026-10-13 burst on `spiritb.uk`
  was one IP (`185.177.72.29`, `curl/8.7.1`) making about 4,000 requests.
- Do not add "Cache Everything" or Edge TTL rules for HTML: the purge reaches Vercel only (`docs/caching.md`).

### Other repos

- **spiritbulb** (`github.com/Spiritbulb/spiritbulb`): three tests in `lib/auth/mcloud-client.test.ts` expect
  `MCLOUD_AUTH_BASE` while the code reads `MCLOUD_BASE`; reconcile. The login-loop breaker
  (`/handoff-failed`, web's `/auth/login?handoff=failed`) and static pages are written; confirm they are
  deployed together. A zip copy of that repo carried dependency bumps (TypeScript 7, vitest 5, lucide 1.x)
  that need inline brand icons and a `session-crypto` type tweak if you take them on purpose.
- **`/moving` page wording** (storefront) says billing, wallet and servers stay on mcloud.co.ke "for now";
  not yet confirmed by the owner. Web's pricing copy still drifts from `plans.ts`, and web's
  `completeOnboarding` should call `createOrgForUser` (section 2.x, earlier in this file).

## Database drift audit (SPI-71, 2026-11-07)

Compared the live `commerce` project with `migrations/`.

- **Functions (19 in `public`):** 11 matched a repo definition by normalized body hash (`get_store_analytics` included; `reach_confirm_vendor` differs only in comments). **8 had no file**: `adjust_org_wallet`, `increment_store_views`, `reach_revoke_courier_key`, `reach_verify_courier_key` and `reach_settle_payment` are captured, unchanged, in `20261107_capture_untracked_functions.sql`; `reach_issue_courier_key` was captured and then dropped (SPI-76); `purchase_store_plan` and `expire_store_subscriptions` are defined by `20261105_expire_store_subscriptions.sql` (applied the same day), so they are not in the capture file.
- **Triggers (3):** all in the repo.
- **RLS policies (8):** none were in the repo; captured in `20261107b_capture_rls_policies.sql`.
- **Check constraints (~50):** most come from the initial schema, which is **not in the repo at all** (the live history starts with `core_schema_part1..4` on 2026-09-19). Not captured.
- **History table:** `20261101_org_invites_token.sql` and `20261103_reach_shoppers.sql` are applied (their objects exist) but missing from `supabase_migrations.schema_migrations`, like the `20261012*` files. The two new capture files are no-ops on the live database and are not applied or recorded.
- **Weaknesses seen, not fixed:** `reach_issue_courier_key` made a key from 4 characters of the vendor id plus 4 `random()` digits (fixed, SPI-76); the `auth.uid()` policies are inert under WorkOS; `reach_vendors` and `reach_product_vendors` are readable by `anon` with `using (true)`.
- **Still open:** a `pg_dump --schema-only` baseline (needs the DB password or CLI) to cover the initial schema, tables and constraints; recording the unrecorded migrations in `schema_migrations`.

## Account deletion (SPI-67, 2026-11-07)

`deleteAccount` (storefront) and `DELETE /api/account` (web) now call one RPC, `delete_user_account` (`migrations/20261107c_delete_user_account.sql`, **written and tested in a rolled-back transaction, not yet applied**). Rules: stores belong to orgs, so no store is deleted; an owned org goes to its longest-serving other admin (owners first) together with its stores; with nobody to take it the call refuses and changes nothing; the person's memberships, sent store invites, vendor links and Nuru chats/notes are removed, and "who did it" columns are set to null. Messages live in `@mcloud/merchant/account-deletion`.

- **Not built: closing an org.** An org with no other admin cannot be deleted by its owner (they are told to contact support). A real close needs an ordered delete: **no foreign key from the store or org tables cascades** (about 35 tables reference `stores`, 10 reference `orgs`, all NO ACTION), so deleting a store with any data fails. The old comments saying store deletion "cascades to products, orders and customers" were wrong.
- One store has `org_id is null`; if its owner deletes their account the RPC refuses (`store_without_org`). Give it an org.
- Before this, web's `DELETE /api/account` deleted the `users` row directly and could never succeed for an org member.
- Apply the migration, then try with a throwaway account that owns an org with a second admin.

## Reach store keys (SPI-76, 2026-11-07)

Store keys are issued by the app (`generateStoreKey`, `RCH-XXXX-XXXX-XXXX`, about 59 bits, Web Crypto). The weak `reach_issue_courier_key` RPC (4 characters of the vendor id plus 4 `random()` digits) was never called by the app; `migrations/20261107d_reach_courier_key_hardening.sql` drops it and revokes any active key not in the current format (one lowercase old-format key, unusable anyway because lookups upper-case the input and it had no members). `confirm-vendor` and `vendor/verify-key` are limited to 10 checks per 15 minutes per user (`allowStoreKeyCheck`, in-memory like the other auth limiters, so per instance). After applying the migration, regenerate `database.types.ts`.

## Close an organization and delete Personal stores (SPI-77, SPI-67, 2026-11-08)

`migrations/20261108_close_org_and_delete_personal_stores.sql` (**not applied when written**) adds `delete_store_cascade` (ordered hard delete of one store, about 45 tables, refuses while Reach vendor payouts are unpaid), `close_org` (what Delete organization now does, in one transaction) and a new `delete_user_account` that deletes the person's Personal stores instead of blocking.

- **Delete organization keeps the stores.** They move to Personal (`org_id = null`), as the button's text always said. It refuses, changing nothing, while the org has servers or a wallet balance (contact support to withdraw). Org members, invites, integrations, wallet history and the org row are deleted. The old action did these as separate calls and left a half-closed org when the last one failed; that is probably how Personal stores came to exist.
- **`org_id = null` is a real state ("Personal"), not a data error.** SPI-79 should be closed as "by design" unless a specific store should belong to an org.
- **Account deletion** hard-deletes the stores the person owns that have no org. It refuses while one of them has unpaid Reach payouts (2 pending payouts exist today). Storage files (`<bucket>/<storeId>/...`) and Vercel custom domains of deleted stores are NOT removed (SPI-73 covers domains); the storefront cache is purged.
- **Still not rewired:** the three store-delete actions (`org/actions.ts`, `org/pick/actions.ts`, `stores/actions.ts`, and `lib/merchant/store-sections.ts`) delete `store_members` first and then try `stores`, which fails for any store with data, leaving it with no members. They should call `delete_store_cascade`.
- Validated before applying, in rolled-back transactions on real data: `delete_store_cascade` over all 44 stores (42 ok, 2 refused for unpaid payouts, 0 errors); `close_org` over all 44 orgs (43 ok, 1 refused for balance); `delete_user_account` over all users (10 ok, 43 sole owners refused).

## Store delete (SPI-80, 2026-11-08)

The web Stores page (`stores/actions.ts`) and the mobile hub route (`lib/merchant/store-sections.ts`) now call `delete_store_cascade` through `@mcloud/merchant/store-deletion`, in one transaction. Both used to fail for any store with data (no foreign key cascades), and the mobile path had already removed the store's members by then. The unused `deleteStore` copies in `org/actions.ts` and `org/pick/actions.ts` were deleted. Because deletion now really happens, the web dialog asks for the store name (the mobile route already did). Storage files and the custom domain are still not removed (SPI-73).

## Org Overview follow-ups (2026-11-27)

Found while reviewing the Overview redesign (`apps/web/app/(merchant)/org/[orgSlug]/(org)/`); none blocks it.

- **`CurrencySales` duplicates the admin `RevenuePanel`.** `overview-view.tsx` has its own copy of the per-currency block from `apps/web/app/admin/dashboard-view.tsx` (without the card). Move one component into `@mcloud/ui/kit` and use it in both.
- **The storefront Orders tab loads only the newest 100 orders** (`listOrders` in `apps/storefront/lib/admin/order-actions.ts`), so its tab counts can be lower than the Overview's, which loads up to 10,000 recent orders plus every older paid, unfulfilled one. Underpaid is also counted over 30 days on the Overview but has no age limit in the tab. Page the tab or count server-side.
- **The org layouts don't check membership.** `(org)/layout.tsx` renders `OrgShell` (org name and logo) for any signed-in user; only the pages 404 non-members. Pre-existing; check membership in the layout with `loadMembership` (it is cached, so the page's check costs nothing extra).
- **`getStorePlans` ignores its query error** (`packages/merchant/src/plans-server.ts`) and returns every store as free, so a failed query looks like "no paid plans". Throw (callers that only show badges already catch) or return the error.

## Server panel (2026-11-28)

The panel for apps, domains and the firewall on a running server is built against a contract
([server-agent.md](server-agent.md)) and a mock. What is left, in the order it blocks real use:

- ~~**Live mode is off.**~~ **Done 2026-11-28 (slice 1):** enrolment, install through cloud-init and per-server panel availability are built ([server-agent.md](server-agent.md#enrolment)). `AGENT_RELEASE` is pinned to `server-agent-v0.1.0`, and install is on in staging (end-to-end run: [test-runs/2026-11-28-server-agent-e2e](test-runs/2026-11-28-server-agent-e2e/README.md)). Production needs the same three env vars and its own signing key.
- **Install takes about 6 minutes** (17:12:28 create to 17:18:36 enrolled on reverb); the agent's own start and enrolment take 3 seconds, the rest is cloud-init. Two ways to shorten it: ship the release binary gzipped (127 MB raw; roughly halves the download, and the install script checks the hash of the archive before unpacking), and build servers from an image with Docker already installed instead of installing it from apt every time (a custom template on UpCloud and in the reverb stand-in).
- **No way to delete a server from the panel**, and the API's DELETE on a running server comes back as a bare 502 (UpCloud refuses with 409 until it is stopped). Stop first, or map the 409 to a clear message, and add the button.
- **Agent release joins semantic-release (do before staging merges to main).** Today the agent is released by
  bumping `tools/server-agent/package.json` and pushing a `server-agent-v*` tag by hand
  (`.github/workflows/server-agent-release.yml`), which breaks main's "no hand-made versions or tags" rule. Also, once
  on main, agent commits would bump the platform's `v*` version and appear in its release notes. To change:
  - A second semantic-release config with `tagFormat: "server-agent-v${version}"` that counts only commits touching
    `tools/server-agent` and `packages/agent-protocol`, and the platform's config ignoring those same commits.
    semantic-release has no path filter of its own, so this needs a monorepo plugin or a custom commit filter.
  - Build and publish in the same workflow run as the release (the way Reach's `release.yml` calls `ship.yml`):
    a tag pushed with `GITHUB_TOKEN` does not trigger another workflow's `on: push: tags`, so the current
    tag-triggered workflow would never run. Take the version from the release, not a hand-edited `package.json`.
  - Keep the hash pinned in the platform (`AGENT_RELEASE` in `apps/web/lib/server-agent/agent-cloud-init.ts`); the
    pin is what refuses a tampered release asset. Automate the bump instead: the release opens a PR that sets
    `version`, `url` and `sha256`.
- **The agent covers health, stats and containers only.** The apps catalogue, domains and firewall are not built, so the contract for them is still a draft.
- **Servers behind NAT** (a home server) cannot take inbound connections from the platform. Open question in the spec: a tunnel, or an agent that dials out.
- **Agent follow-ups (slice 1):** container `cpuPercent` always reads 0 (the agent takes a one-shot stats sample, which has no previous reading to compare with; use a streamed sample or two reads). `restartCount` is always 0 (the list endpoint does not carry it; it needs an inspect per container). The agent has no self-update, so a new version only reaches servers created after `AGENT_RELEASE` is bumped. An expired enrolment token has no re-issue button.
- ~~**Two styles on one page.**~~ **Done 2026-11-28:** start, stop and restart are `powerAction` in `[uuid]/actions.ts`, behind the same `runServerAction` checks as the panel. The JSON route `/api/org/[orgSlug]/servers/[uuid]` lost its POST (it keeps GET, PATCH and DELETE).
- ~~**Shared helpers live in a route folder.**~~ **Done 2026-11-28:** `new-server-logic.ts` and its test moved to `apps/web/lib/`.
- **A server's state reads "Running", not "Started".** The server list and the panel share `servers/server-state.ts` (`stateLabel`); the list used to print the raw state.
- ~~**No billing panel yet.**~~ **Done 2026-11-28:** the Overview tab shows owners and admins the server's rate (from `server_billing`), when it was last charged or that charging is suspended, and how long the wallet lasts at that rate (`lib/server-billing-logic.ts`). Servers created before hourly billing have no row and say so.

## Reach sign-in through spiritb.uk (2026-11-29)

- **Remove `/api/mobile/auth/google/*`** (`start`, `callback`, `redeem`) once no active Reach install is below the Spiritbulb-sign-in versionCode (check active installs by version in Play Console). Older builds still sign in through it; the new flow uses `/api/mobile/auth/handoff/redeem`. Until then it is the weaker path: it mints unbound tickets (no PKCE challenge), so whoever catches the `reach://` redirect can redeem one (its start route at least forces Google's account chooser). Drop the "refuse challenge-bound tickets" check in the Google redeem route with it.
