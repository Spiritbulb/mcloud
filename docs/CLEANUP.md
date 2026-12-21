# Known debt and cleanup

What is left to fix, tidy or verify, ordered by priority. It began as the list of what moving store settings
from `apps/web` to `apps/storefront` left behind and is now the general debt log. Finished items move to
[Done](#done) as one line; git history has the original write-ups.

Legend: **P0** broken or unsafe now, **P1** do soon, **P2** tidy. Section numbers are stable because other docs
cite them (for example §2.5), so gaps are finished sections.

**Before deleting anything listed as unused:** verify with a repo-wide grep and `tsc`. Dynamic imports, scripts,
Vercel-side config and `packages/themes`' relative imports into the storefront all defeat a naive scan.

*Last checked against the code and the production database: 2026-11-30.*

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

## Needs a live check

Built and tested in code, never confirmed in production. Do these before trusting the paths they cover.

- [ ] **A real M-PESA STK payment and a real PayPal payment** after the payment rewrite: amounts come from the
  stored order, underpayment is refused, and the Daraja callback confirms with STK Query before marking an order
  paid (`docs/payments.md`). Partly seen (2026-12-04): a PalPluss STK push from `locdessence.com` reached the phone
  and the failed payment (insufficient funds) was recorded on the order; spiritb has been paid end to end. Still
  unseen on mcloud: a **successful** STK payment marking an order paid, the Daraja path, and PayPal.
- [ ] **Delete `NEXT_PUBLIC_API_BASE_URL` from the storefront Vercel project** (leave it on web). Checkout on a
  custom domain works (an order was placed from `locdessence.com/checkout` with a delivery zone, 2026-12-04).
- [ ] **The cache purge.** Edit a product via the mobile app or web; the public page should change at once, not
  within the hour (`REVALIDATE_SECRET` is set on both Vercel projects).
- [ ] **The order page** (`/store/[slug]/orders/[orderNumber]`): anonymous shows the basic view and a sign-in prompt,
  the signed-in owner sees delivery details, and sign-in returns to the order. Verified at API and HTML level only.
- [ ] **The mobile handoff to web settings.** It relies on `WORKOS_COOKIE_DOMAIN` being set on **web** (it is, for
  production), which writes the cookie during `/auth/handoff`. Reach's web links skipped the handoff entirely, so a
  tap on a web order landed on the Spiritbulb login (seen 2026-12-04); fixed on Reach `fix/web-handoff` (`openOnWeb`),
  shipped in Reach v1.1.5 (OTA at 20%, 2026-12-04). Check from both apps.
- [ ] **The handoff shares one refresh token between the app and the web session.** WorkOS refresh tokens are
  single-use, so whichever side refreshes second loses: a web session kept open past the access token's lifetime can
  sign the app out at its next refresh (or the app's refresh ends the web session, which is harmless). Merchant app
  and Reach both mint this way. Watch for "signed out after opening web" reports before redesigning.
- [ ] **The UpCloud suspend path** of server billing (`bill-servers`), untested since no servers existed when it was
  written.

---

## 1. P0: security

### 1.4 `createClient()` is service-role everywhere
`packages/db/src/server.ts` builds the client with `SUPABASE_SERVICE_ROLE_KEY`, so RLS is bypassed on every server
path and authorization lives only in route code. Not a bug by itself, but every missed check is a data leak.
Medium term: split an explicit, rarely used `createAdminClient()` from an RLS-respecting client for user-scoped reads.

### 1.5 Unauthenticated routes
Reviewed and fixed: the PalPluss webhooks re-fetch the transaction; the Daraja callback and `mpesa/status` confirm
with STK Query; the `shopify/storefront` proxy is gone; `partner/*` needs `x-partner-secret`. Since 16 Dec 2026,
`/api/store/*/orders/*` blocks an IP after 30 failed lookups in 15 minutes (found orders never count, because
shoppers share carrier IPs) and `payments/mpesa/test-credentials` allows 10 tests per user and store in 15 minutes
(`app/api/store/_route-ratelimit.ts`). Both are per instance; a Cloudflare rule would make the order limit global.

### 1.6 ~~Auth0 secrets in the Vercel env~~ (done 16 Dec 2026)
No `AUTH0_*` variable is left in the mcloud-web or reach-web (storefront) Vercel projects or in the local env files,
and git history holds only the variable names, never a value.

### 1.7 Open route findings
- ~~**Legacy Supabase-Auth pages** in web~~ (done 16 Dec 2026): `auth/confirm`, `auth/error`, `auth/forgot-password`,
  `auth/update-password`, `auth/sign-up-success` and the two password forms are deleted. Web now imports no browser
  Supabase client (`browser-db.test.ts`).
- **No uniform route shape.** Every route declares a `@route-kind` checked by a test (`docs/api.md`), but error
  shapes, input validation (no schema library) and rate limiting are still per route.

---

## 2. P1: duplication

### 2.5 Duplicate payment routes (done 2026-12-05)
The storefront's unused copies (`api/store/[slug]/payments/{mpesa/{status,stk-push},paypal/*}`) are deleted; its
`mpesa/test-credentials` stays. Web owns the payment routes, and providers call web: the Daraja callback URL is
`https://mcloud.co.ke/api/payments/mpesa/callback` and PayPal's `return_url` is built from `appUrl`.

### 2.6 Duplicate libraries (done 2026-12-04)
`store-managers` now lives once, in `@mcloud/merchant/store-managers`; the storefront's diverged `lib/merchant/stores.ts`
copy is deleted. Store access takes the higher of the store and org roles (`role-logic.ts`).

### 2.7 Duplicate stylesheet
`apps/storefront/app/(merchant)/globals.css` is a ~1000-line copy of `apps/web/app/globals.css`. Move the shared
tokens into a package (for example `packages/ui/src/theme.css`) and `@import` it from both. Until then, token
changes are made twice. The no-flash theme script and font setup in the root layouts are copied too.
The store dashboard's Reach look is deliberately separate (`reach-theme.css`, loaded after the copy).

### 2.12 Overview data Home no longer shows
`getStoreOverview` (`packages/merchant/src/store-data.ts`) still loads recent orders, the 14-day `daily` series, the
funnel and the top product, which the old Overview showed. Reach Home (2026-12-07) shows none of them; Analytics and
Orders have their own queries. Drop those queries and fields (and `overview-series` if nothing else uses it) once the
`/api/store/[slug]/overview` route has no other caller.

### 2.13 Unused `packages/ui/src/sonner.tsx`
The shadcn Sonner wrapper is imported nowhere, and it passes colour tokens bare (`var(--popover)`), which are RGB
triplets in these apps, so its toasts would have no background. Toasts go through `@mcloud/ui/kit/toast` (2026-12-08).
Delete `sonner.tsx` (and its `next-themes` and `lucide-react` use, if nothing else in `packages/ui` needs them).

### 2.9 `packages/themes` imports from `apps/storefront`
`packages/themes/src/classic/{ProductDetailPage,CheckoutPage,ServiceDetailsPage,ProductsPage,ReviewsSection,CartPage}.tsx`
import `MdxContent`, `WishlistButton`, `CopyButton`, `CartContext`, `CustomerAuthContext` and `StoreContext` from
`apps/storefront` by relative path. A package depending on an app inverts the layering. Move those modules into
`packages/themes` (or a new shared package) and import them normally. Done so far: the pure logic (`currency`,
`checkout-details-logic`, `delivery-zones-logic`, `guest-checkout-logic`) moved to `@mcloud/merchant` (2026-12-21);
the React components and contexts remain.

### 2.9b Reach shoppers move to the WorkOS shopper environment (phase 2)
The storefront left Supabase shopper auth (phase 1). Reach (`apps/web`: `customer-token`, `requireReachShopper`,
`reach_shoppers`) still verifies Supabase tokens. Move it to the shopper WorkOS environment, then switch off Supabase
shopper auth and delete `packages/db/src/customer-token.ts`. Link existing Supabase shoppers by confirmed email
(as `decideLegacyLink` does for old buyers).

### 2.10 Reach WorkOS buyer path
Reach shoppers sign in with Supabase and use `/api/mobile/reach/shop/*`. The WorkOS buyer routes
(`reach/confirm-buyer`, `reach/orders`, `reach/orders/[orderId]`) and the WorkOS branch of
`requireMobileUserOrShopper` remain for old app builds. Remove them, and `reach_users` rows with role `buyer`, once
analytics show no old builds checking out. Keep `reach_shoppers.legacy_user_id`: linked buyers' history depends on it.

---

## 3. P1: infrastructure and config

### 3.3 `turbo.json`
The trading routes and their `TRADING_VERCEL_*` names were removed on 2026-12-04 (the `trading_apps` table is still
there). Still to do: prune the `env` list to what each app reads, then split per app with package-level `turbo.json` so a web-only variable doesn't invalidate the
storefront's cache. Read the installed turbo docs first (AGENTS.md).

### 3.5 CI doesn't build
`.github/workflows/ci.yml` runs `typecheck lint test` but not `next build` (needs production env vars and network
for Google Fonts). Add it once fonts are self-hosted (`next/font/local`) or dummy envs exist.

### 3.7 Vercel project settings (outside the repo)
- The storefront project's domains include `shop.mcloud.co.ke`, `locdessence.com` and `locdessence.shop`: confirm
  each is intended, and decide when `shop.` can redirect to `app.`.
- Storefront previews have `ssoProtection`, so `/org/*` previews need Vercel login plus WorkOS; add the preview URL
  pattern to WorkOS redirect URIs to test auth there.
- Check for a Vercel cron entry pointing at the deleted `/api/cron/reconcile-subscriptions` (not in `vercel.json`).
- After a clean observation period, change the 307s to 308s in `apps/web/proxy.ts` (`STORE_SETTINGS_RE` and
  `storefrontRedirect`). Browsers cache 308s, so only flip once every mapping is right.

### 3.8 Uploads: private B2 bucket behind a proxy
Merchant uploads are in a **private** Backblaze B2 bucket, served through `apps/storefront/app/api/media/[...key]`
and saved as `https://app.mcloud.co.ke/api/media/<key>` (cached a year; keys are unique per upload).
- If the bucket can be public: set `B2_PUBLIC_URL` (storefront) so new uploads link to B2 directly; keep
  `/api/media` for saved URLs or rewrite those rows. Or keep it private on purpose and gate draft-product images in
  `/api/media` (`docs/architecture.md` § Uploads).
- Old R2 URLs (`pub-….r2.dev`) are dropped on public pages and settings asks for a re-upload
  (`@mcloud/merchant/retired-images`). Once none are left (`… where images::text like '%r2.dev%'`), delete that
  handling.

### 3.9 UpCloud key in two places
`apps/web/lib/upcloud.ts` reads `UPCLOUD_API_TOKEN` from the Vercel env, while `bill-servers` reads the Vault secret
`UPCLOUD_API_KEY` (`get_upcloud_api_key()`). Move web to one source so a rotation is one change.

---

## 4. P1: finishing the Auth0 removal

The Auth0 provider, its dependencies and `AUTH0_*` in `turbo.json` are gone. Left:
- **Identity mapping.** `AuthUser.id` is the WorkOS `externalId` (the old `auth0|…` id) when present, and
  `ensureLinked()` (`packages/auth/src/legacy-link.ts`) links legacy rows. Count users in WorkOS without an
  `externalId`; only when every active user is linked, delete `ensureLinked` and its call sites. Removing it early
  breaks every foreign key keyed on `auth0|…`.
- The one-time scripts `apps/web/scripts/{migrate-users-to-workos,link-workos-externalids}.mjs`: delete once the
  migration is confirmed complete.
- The env secrets (§1.6).

---

## 5. P2: naming, comments, docs

- `menengai.cloud` still appears in `apps/storefront/lib/host.ts` (header and `PLATFORM_APEX_DOMAINS` doc; the
  "migrating" note is stale). `packages/merchant/src/storefront-url.ts` mentions it as history; keep that.
- `PLATFORM_APEX_DOMAINS` is defined in both `apps/storefront/lib/host.ts` and `apps/web/proxy.ts`. Put it in
  `@mcloud/merchant` (or `@mcloud/config`).
- `apps/web/components/mcloud-nwlt].png`: stray filename with a bracket; rename or delete.
- `docs/superpowers/**` plans reference settings paths under `apps/web` that no longer exist. Historical: add a note
  at the top of any still in use, or move them to an `archive/` folder.
- Comments in the route groups: make clear `(merchant)` is the signed-in surface and `(storefront)` the public one.
- `apps/web/CHANGELOG.md` is generated; leave it.

---

## 6. P2: performance follow-ups

Done: auth skipped for static files and cookie-less requests, static marketing and `/docs` pages, edge-cached
public store pages ([caching.md](caching.md)), slower wallet poll, `ensureLinked` negative cache, storefront proxy
lookup cache, web's org layout no longer loads picker data. Remaining, by expected payoff:

1. Drop per-request `getSession()` from layouts that only need "is there a session".
2. The proxy runs for every request, cached pages included (custom-domain lookup and redirects need it).
3. Cache purge is triggered from application code, not the database. A trigger calling the purge endpoint would
   also catch manual SQL and anything forgotten; new reviews and stock changes from orders aren't wired today (they
   show within the hour).
4. The wallet pill could read the balance from the layout's data instead of polling, or use a visible-tab-only SSE.
5. The storefront proxy's custom-domain cache is per instance (60 s, negative results too, so a new domain can take
   a minute). A shared cache (Vercel Runtime Cache or KV) would raise the hit rate.
6. Re-measure after each deploy: Vercel Observability → middleware and function Active CPU by route.
7. Check the `mc_li` hint cookie after logout on a long-lived tab (it clears on the next proxy request).
8. `use cache` + tag invalidation for public store pages, then CDN caching for the public read routes (`no-store`
   today). Move the remaining store pages (`products`, `blog`, `services`, `p/[pageSlug]`) onto
   `lib/store-queries.ts`.

---

## 7. P2: product and platform decisions

- ~~**Admin can't act on orders.**~~ (done 16 Dec 2026) The admin Orders page has audited Cancel (any open order, with a
  reason) and Delete (unpaid orders with no payment trace). The old test order on a live client store was
  already gone when checked on 16 Dec 2026. Test orders go on `spiritb`, never on a client's store.
- **Revenue counts paid orders only** (`migrations/20261204_paid_revenue.sql`, applied 2026-12-04). `get_store_analytics` counted every order not cancelled as revenue and the Overview's
  `store_overview_totals` counted every order of any status, so unpaid orders (KES 293,852 platform-wide against
  17,026 paid) read as money earned. Both now return paid revenue plus `pending_revenue` / `pending_orders`, and the
  Analytics page and Overview show "KES X pending in N orders" under Revenue, linking to the Orders tab's pending
  filter. Follow-ups: show pending in the merchant app and Reach (both read the same keys; they get paid-only
  revenue with no extra work), and the admin dashboard's revenue panel.
- ~~**Manual M-PESA orders marked fulfilled before payment is confirmed**~~ (done 16 Dec 2026) Store owners now see
  the shopper's code with Confirm payment / Code is wrong, and marking an unpaid order delivered asks whether the
  customer paid on delivery (`docs/payments.md`). Orders already marked delivered while pending are untouched.
- **Cookie hygiene.** Cookies set before `WORKOS_COOKIE_DOMAIN` existed are host-only and can coexist with the shared
  one ("logged out on one app"). Consider clearing both host-only and domain cookies on logout.
- **`spiritb.uk` shares the cookie password** with web and the storefront, though cookies can't cross registrable
  domains. Confirm what it needs the password for; one secret in three projects widens the blast radius.
- **Two origins for one product.** The `/org` hub is on web and settings on the storefront, joined by `webUrl()` and
  `storeSettingsUrl()`. Longer term, serve the merchant area from one app or one origin via rewrites.
- **Storefront domain move:** checklist in [storefront-domain-move.md](storefront-domain-move.md).
- **`/moving` page wording** (storefront) says billing, wallet and servers stay on mcloud.co.ke "for now"; not yet
  confirmed by the owner.

---

## 8. Suggested order of work

1. [Needs a live check](#needs-a-live-check): the mobile handoff (Reach fix to release), then a successful payment; then §1.5's
   rate limit and §1.6's secrets. §1.7's remaining items (legacy password pages) can go with §4.
2. Consolidate the payment routes (§2.5) once the providers' URLs can move.
3. Auth0 identity mapping (§4), after counting unlinked users.
4. Duplication and layering (§2.7, §2.9); turbo env split (§3.3); CI build (§3.5).
5. Naming and docs (§5); flip 307 → 308 (§3.7).

For each batch: `npx turbo run typecheck lint test`, a build for anything touching routing, auth, proxy or build
config, and a manual pass: sign in, open settings, save a setting, upload an image, add a domain, open the org hub
from settings and back.

---

## Database

- **No schema baseline.** The initial schema (most check constraints, tables) isn't in the repo; the live history
  starts with `core_schema_part1..4` (2026-09-19). Take a `pg_dump --schema-only` baseline (needs the DB password or
  the Supabase CLI).
- **Two live migrations aren't recorded** (2026-12-04): `20261129_handoff_code_challenge.sql` and
  `20261129_reach_profiles_push_app.sql` are applied (their column, table and RLS exist) but missing from
  `ops.schema_migrations`, so `db:migrate` would re-run them (both are `if not exists`, so harmless). Record them with
  `node scripts/migrate.mjs baseline` limited to those two, or apply later files with `--only`.
- **Three applied migrations were edited afterwards** (`npm run db:status` flags `20261012_…`, `20261012b_…` and
  `20261014c_…`). Compare each file with the live objects and either restore the file or write a new migration for
  the difference.
- **Weak spots seen, not fixed:** the `auth.uid()` policies are inert under WorkOS; `reach_vendors` and
  `reach_product_vendors` are readable by `anon` with `using (true)`.
- **Deleted stores leave files and domains behind** (SPI-73): storage under `<bucket>/<storeId>/…` and Vercel custom
  domains aren't removed by `delete_store_cascade`, account deletion or closing an org.
- **`locd26`'s stand-in Pro grant** (written in SQL, `provider = 'wallet'`, amount 0, Pro until 2026-11-14) has
  lapsed but the row is still there (`store_subscriptions.id = 5afa9344-53c6-4c0a-b8ac-40336b8d7aee`). Re-grant
  through the admin screen if needed, then delete it so the record is honest.
- Two stores have `org_id = null`. That is "Personal" and is by design (SPI-79 can close as such) unless a specific
  store should belong to an org.
- **Frozen colour columns** (colour schemes, 2026-12-08). Colours now live in `store_themes.colors`. The twelve old
  columns (`primary_color` … `dark_secondary_color`, listed as `LEGACY_COLOR_COLUMNS` in
  `apps/storefront/lib/theme-schema.ts`) and `stores.settings.colorMode` are no longer written, and only
  `lib/color-legacy-logic.ts` reads them, to convert a store that has never saved colours. To retire them: write each
  store's converted system into `colors` (a migration, or a script over `effectiveColorSystem`), then drop the
  columns, the `colorMode` key and the conversion's fallback path.

---

## Org Overview follow-ups (2026-11-27)

Found while reviewing the Overview redesign (`apps/web/app/(merchant)/org/[orgSlug]/(org)/`); none blocks it. The
layout membership check is in §1.7.

- **`CurrencySales` duplicates the admin `RevenuePanel`** (`overview-view.tsx` vs `apps/web/app/admin/dashboard-view.tsx`).
  Move one component into `@mcloud/ui/kit` and use it in both.
- **The storefront Orders tab loads only the newest 100 orders** (`listOrders` in
  `apps/storefront/lib/admin/order-actions.ts`), so its counts can be lower than the Overview's (up to 10,000 recent
  orders plus every older paid, unfulfilled one). Underpaid is counted over 30 days on the Overview but with no age
  limit in the tab. Page the tab or count server-side.
- **`getStorePlans` ignores its query error** (`packages/merchant/src/plans-server.ts`) and reports every store as
  free, so a failed query looks like "no paid plans". Throw (badge-only callers already catch) or return the error.

---

## Server panel (2026-11-28, updated 2026-12-03)

The panel for apps, domains and the firewall on a running server is built against a contract
([server-agent.md](server-agent.md)). The agent is now Go (about 8 MB, 13.5 MB RSS on a VM), servers made from the
prepared image enrol 41 seconds after create, and create, delete, heartbeat, reinstall and self-update are built
(design: `docs/superpowers/specs/2026-12-02-server-agent-go-and-reliability-design.md`; run:
`docs/test-runs/2026-12-02-go-agent-prepared-image`). All of it is on `staging`. Left, in the order it blocks real use:

- **Switch billing and reconcile to the cron Worker** (`tools/cron-worker`, README there). Billing now runs as
  `/api/cron/servers/bill` (`lib/server-billing.ts`: lifecycle filter, window claims, atomic charging, own backend only)
  instead of the `bill-servers` Edge Function, and the Worker replaces the GitHub Actions reconcile job, whose
  5-minute schedule ran hours apart. Order: put `SERVERS_CRON_SECRET` in the Worker's staging environment (same value
  as the staging deployment), deploy it, then apply `migrations/20261222b_retire_bill_servers_job.sql` so the old job
  never runs beside it. Production: the same once the routes are on `main`, with its own secret in Vercel. Afterwards
  delete the deployed Edge Function, `supabase/functions/bill-servers`, `check_bill_servers_token` and its Vault token.
  No server had a billing row when this was written (2026-12-22), so nothing was charged either way in between.
- **Billing trusts the cached `servers.state`.** Reconcile refreshes it every run, so it is right only where the
  Worker runs reconcile; until production's Worker is deployed it changes there only on page visits and power actions.
- **UpCloud prepared template** is written up (`tools/server-agent/images/upcloud-build-template.md`) but not built;
  first check whether private templates work across zones. Until then production servers take the slow stock install.
- **Not yet run through the staging UI:** the Delete button, Reinstall agent, an update 0.3.0 → later and a forced
  rollback. The flows are unit tested and the delete flow was run against reverb.
- **Apps catalogue, domains and firewall are not built** in the agent, so that part of the contract is a draft.
- **Relay is live in production (2026-12-03).** Reverb is enrolled with production as an own server on agent
  0.5.0; run: `docs/test-runs/2026-12-03-relay-production`. Left: `SERVER_AGENT_INSTALL` is also set on Vercel
  preview, which has no relay variables, so a preview deployment would install agents that can't connect; remove it
  there or give preview a relay.
- **0.4.0 agents can't take a pre-release.** Agents before `0.5.0-rc.1` compare versions without pre-release
  support, so they ignore an `-rc` offer and refuse it from the panel's Update button ("not newer"). Staging now
  pins 0.5.0 too (fast-forwarded to main, 2026-12-03); tick this once the staging VM reports 0.5.0. The panel still
  shows the button because it decides with the platform's comparison; harmless once no agent older than rc.1 is left.
- **Agent: one instance only, and refuse unknown arguments.** `mcloud-agent --version` ignores the flag and starts a
  second agent with the same identity, which fights the service on the relay (seen on staging). Take a lock in
  `/var/lib/mcloud/agent` and exit on unknown arguments (`tools/server-agent/cmd/mcloud-agent/main.go`).
- **Relay: disconnect racing a certificate fetch.** "Remove from mcloud" landing during the one-request window in
  which the relay fetches that server's certificate can re-cache it, so the agent stays connected (idle) until it
  reconnects past the 5-minute TTL. A disconnect generation counter checked before caching would close it
  (`tools/agent-relay/src/server-relay.ts`).
- **WAF and `/api/agent/*`.** A custom rule that challenged requests without a user agent blocked the relay's
  certificate fetch (removed 2026-12-03). Any new WAF rule must skip `/api/agent/*`: those calls are
  machine-to-machine and gated by the relay secret or agent signatures.
- **Sample sections in the panel shell.** Metrics, Logs, Console, Backups, rename and resize (and Domains and
  Firewall on the Go agent) are screens on sample data, shown only on staging/reverb and with the mock agent
  (`panelSources()` in `apps/web/lib/server-agent/panel-gate.ts`). Each needs an agent feature or an UpCloud call
  before it is live; until then production shows Overview, Apps and Settings.
- **Relay and own-server follow-ups** (minor, found in review, none blocks the rollout):
  - The panel is not scoped to this deployment's backend: staging can open production's own (and cloud) servers, which
    fails safe but shows a misleading "isn't answering" (`listOrgServerUuids`, `loadPanelContext`, `getAgentRecord` in
    `apps/web/lib/servers-db.ts`, `server-agent/index.ts`). Answer 404 for another backend's rows.
  - Unauthenticated `/v1/connect` calls: the Worker refuses a bad timestamp or malformed signature before touching
    a Durable Object (`gateRequest`), but a well-formed connect with any uuid still makes the relay fetch a
    certificate (5 s per-object throttle). The Cloudflare rate-limiting rule on `/v1/connect` now limits this.
  - The platform transport reads the relay's answer whole before checking its size, and `relayFailure` reads error
    bodies unbounded (`apps/web/lib/server-agent/agent-transport.ts`).
  - Agent: a relay URL change cancels in-flight requests (`cmd/mcloud-agent/main.go`), requests have no concurrency
    cap (`internal/relay/client.go`; each now has a deadline), and shutdown no longer drains in-flight requests.
  - Machine IP: the filter in `tools/server-agent/internal/machine` skips loopback and Docker interfaces but not
    `lxdbr0`, `virbr0`, `cni`, `flannel` or `podman`, and reverb (now enrolled in production) has `lxdbr0`.
  - Add your own server can leave an orphan row if issuing the enrolment fails after the row is created; a retry
    makes a second one (`apps/web/app/(merchant)/org/[orgSlug]/(org)/servers/own/actions.ts`).
- **Agents from 0.2.0 or earlier** have no rollback script and so cannot update themselves; Reinstall agent moves them
  to the current release.

---

## Reach

- Reach orders don't appear in a store's own Orders tab.
- Munch Hub is still a hand-linked legacy vendor.
- The rebrand.
- No tests for the `reach_users`-based mobile routes.
- **Remove `/api/mobile/auth/google/*`** (`start`, `callback`, `redeem`) once no active Reach install is below the
  Spiritbulb-sign-in versionCode (Play Console, installs by version). Until then it is the weaker path: it mints
  tickets without a PKCE challenge, so whoever catches the `reach://` redirect can redeem one. Drop the "refuse
  challenge-bound tickets" check in the Google redeem route with it.
- One Reach role per account (`reach_users.user_id` is the key), by design: an account can't be both buyer and vendor.
- **Rework the courier flow.** Marking a Reach order delivered releases escrow. Today any store member can do it,
  including couriers and staff who joined with a key; each release is audited and the owner gets a push
  (`noticeDeliveryReleased`). The owner's decision (2026-12-05): keep it open to the team for now, and later give
  couriers their own step, such as proof of delivery or buyer confirmation, so that releasing money is not a plain
  staff action.

## Leftovers waiting on old app builds

- **Nuru:** delete mcloud's Nuru code (`apps/web/app/api/mobile/{notes,chat}`, `nuru_*` tables, storage bucket) once
  the new Nuru mobile app ships; it is ported to `apps/nuru/lib/ai/`.
- **The `subscribe` stub** (`apps/web/app/api/mobile/stores/[slug]/subscribe`), left from Google Play billing.

## Cloudflare

Cloudflare proxies `mcloud.co.ke` and `spiritb.uk`. The connector available to Claude is **read-only**; applying
rules needs WAF edit permission on those zones.

- [ ] Confirm the dropped "block if country is not KE" rule is gone (it would block Vercel's US functions calling
  `/api/partner/*` and `/api/revalidate`, payment webhooks, certificate renewals and uptime monitors).
- [ ] Raise minimum TLS from 1.0 to 1.2 on both zones.
- [ ] For foreign scanner traffic, one rule per zone, action **Managed Challenge**:
  `(ip.src.country in {"BE" "FR" "NL" "AU" "KR" "IN" "US" "DE" "PL"}) and not starts_with(http.request.uri.path, "/api/") and not starts_with(http.request.uri.path, "/.well-known/") and not cf.client.bot`.
  Optionally block `http.user_agent contains "curl/"` outside `/api/`.
- Don't add "Cache Everything" or Edge TTL rules for HTML: the purge reaches Vercel only (`docs/caching.md`).

## Other repos

- **spiritbulb:** confirm the login-loop breaker (`/handoff-failed`, web's `/auth/login?handoff=failed`) and
  its static pages are deployed together.
- **mcloud-mobile:** run `npx tsc --noEmit` after the Google Play billing removal (not type checked when it was made).
  `src/lib/config.ts` comments still say web hosts "the deep-link targets"; settings now redirect.

---

## Done

- **Org creation** (§2.11, 17 Dec 2026): web's `org/actions.ts` and `api/mobile/orgs` call `createOrgForUser`.
- **Shop contact email** (17 Dec 2026): General settings sets `settings.contact.email` (`updateContactEmail`, validated in `general/contact-email-logic.ts`), which the checkout links to.
- **Root `eas.json`** left over from the mobile move, removed 17 Dec 2026.
- **spiritbulb `MCLOUD_BASE`** (20 Dec 2026): the tests already used `MCLOUD_BASE`; `.env.example` still named `MCLOUD_AUTH_BASE` with a `/auth` suffix and now matches the code.

One line each; git history has the details.

- **Security:** web `/api/upload` deleted and the storefront's scoped to `<bucket>/<storeId>/…`; credentialed CORS
  dropped; payments priced and settled from the stored order, Daraja confirmed by STK Query; PalPluss webhooks
  re-verify; integrations GET allowlisted; `/api/docs` behind `requireAdmin()` (and `docs_pages` has RLS on with no
  policies or anon grants); every route declares a checked `@route-kind`; the only `auth.getUser()` calls left are the
  shopper (customer) paths, which is correct.
- **Database lockdown** (2026-10-14, re-checked 2026-11-30): `anon` and `authenticated` hold no table grants; the
  browser no longer queries the database; `bill-servers` reads its token and the UpCloud key from Vault.
- **Migrations:** every file up to `20261128` is recorded in `ops.schema_migrations`; account deletion, close org,
  store delete (`delete_user_account`, `close_org`, `delete_store_cascade`) and the courier-key hardening are live;
  untracked functions and RLS policies captured (SPI-71).
- **Plans:** one source of truth (`resolvePlan()`); Google Play billing removed and no Play subscription is still
  active; `expire_store_subscriptions` lapses wallet-paid plans; pricing copy on web and the storefront reads
  `plans.ts`.
- **Dead code and deps:** ~25 orphan files and ~50 unused dependencies removed; `apps/web/lib/liquid.ts` and the
  duplicate `integrations`/`test-credentials` routes deleted; `wrangler.jsonc` removed; owner-banner header injection
  removed.
- **Tooling:** lint repaired (ESLint 9, 0 errors); CI runs `typecheck lint test`; tests run per workspace via
  `npm test`; Dockerfiles fixed (still Node 22); dead `turbo.json` env names pruned.
- **Server panel:** power actions share the panel's checks; helpers moved to `apps/web/lib/`; billing card on the
  Overview; server state labels shared (`stateLabel`); live mode with enrolment and cloud-init install (slice 1).
- **Store delete** (SPI-80) and **Reach store keys** (SPI-76) done.
- **§1.7 (2026-12-04):** `POST /api/mobile/upload` requires a `<storeId>/…` path in a store the caller manages;
  both org layouts 404 non-members; the dead Pesapal and IntaSend checkout paths are removed. Reach sign-up for a
  new account confirmed working.
- **Mobile uploads in B2** (PR #16): `/api/mobile/upload` never overwrites (unique keys), and it, the Reach
  product-photo and Reach avatar routes store in B2 like the storefront (the B2 client and key rules are in
  `@mcloud/merchant`). Needs the `B2_*` variables on web.
