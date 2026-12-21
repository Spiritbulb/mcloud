# Architecture

## The pieces

```
                       ┌────────────────────────────┐
 mobile apps ────────► │ apps/web   mcloud.co.ke    │ ◄── partner sites (spiritb.uk)
 (bearer tokens)       │ marketing, login, org hub, │
                       │ billing, servers, wallet,  │
 merchants ──────────► │ admin, /api/mobile, /api/  │
 (browser)             │ partner, webhooks          │
        │              └───────────┬────────────────┘
        │ shared WorkOS cookie     │ Supabase (Postgres, service-role)
        ▼                          │
 ┌────────────────────────────┐    │
 │ apps/storefront            │ ◄──┘
 │ app.mcloud.co.ke           │
 │  • /org/{org}/{store}/     │  store settings + /api/store/*
 │    settings   (signed in)  │
 │  • /store/{slug}, /{slug}  │  public stores
 │ custom domains             │  rewritten onto /store/{slug}
 └────────────────────────────┘
        │
        ▼ Backblaze B2 (uploads), PayPal, PalPluss, Safaricom Daraja (merchants' own apps)
```

Two Next.js apps, one database (Supabase), shared packages (plus `apps/nuru`, which is isolated; see
[nuru.md](nuru.md)). Web and storefront are separate Vercel
projects and separate origins; the merchant session is shared by a cookie scoped to
`.mcloud.co.ke` (`WORKOS_COOKIE_DOMAIN`), so signing in on web also signs you in on the
storefront's `/org/*`.

**Regions.** The database is in Frankfurt (Supabase `eu-central-1`), so both apps' functions run in Frankfurt
too (`"regions": ["fra1"]` in `apps/web/vercel.json` and `apps/storefront/vercel.json`; the Vercel projects are
`mcloud-web` and `reach-web`). A route makes several database calls one after another, and from Vercel's
default `iad1` each one crossed the Atlantic (about 90 ms each); the mobile apps felt it most. Keep the
functions next to the database.

## Who owns what

| Concern | Lives in |
|---|---|
| Marketing site (`/home`, served at `/`), docs, beta signup | `apps/web` |
| Login/logout/magic-code, SSO handoff, invites | `apps/web` (`app/auth`, `app/api/auth`, `app/api/_handoff`). The storefront links to them only through `lib/auth-urls.ts`; see [storefront-domain-move.md](storefront-domain-move.md). |
| Org hub, org members, billing, servers, wallet | `apps/web` (`app/(merchant)/org`) |
| Platform admin | `apps/web` (`app/admin`, `app/api/admin`); see [Admin console](#admin-console) |
| Mobile and partner APIs | `apps/web` (`app/api/mobile`, `app/api/partner`) |
| Storefront marketing (`/`), the `/moving` explainer, `/start` onboarding, `/login` and `/signup` entry points | `apps/storefront` (`app/(marketing)`) |
| Public stores (home, products, services, blog, cart, checkout, accounts) | `apps/storefront` (`app/(storefront)`) |
| Store settings UI, the Editor, and the `/api/store/*` routes | `apps/storefront` (`app/(merchant)`, `app/api/store`) |
| Uploads to B2 | `apps/storefront` (`app/api/upload`, `app/api/media`) and the mobile upload routes in `apps/web`; shared client and key rules in `@mcloud/merchant` (`b2`, `upload-key`) |
| Logic needed by both apps | `packages/merchant` (plans, stores, store data, payments rules, seed pages) |
| Nuru (study feed, PDF notes) | `apps/nuru`, a separate app with its own Neon database and B2 bucket; see [nuru.md](nuru.md) |
| Sending email | `packages/mail` (`sendEmail`, which never throws, and escaped templates in `@mcloud/mail/templates`) |

Rule: settings and `/api/store/*` live in the storefront; anything both apps need goes in
a package. Do not copy files between apps (that is how the payment routes and
`lib/merchant/*` diverged; see [CLEANUP.md](CLEANUP.md) §2.5–2.6).

## Hosts and routing

| Host | App | Notes |
|---|---|---|
| `mcloud.co.ke` | web | `apps/web/proxy.ts` runs auth, redirects old `/org/:org/:store/settings/*` URLs to the storefront (307). |
| `app.mcloud.co.ke` | storefront | `/org/*` is the signed-in merchant area; `/{slug}` and `/store/{slug}` are public stores. |
| `shop.mcloud.co.ke` | storefront | Legacy origin; **must keep resolving**, merchants' links and QR codes point at it. |
| a merchant's own domain | storefront | The proxy looks the host up (`stores.custom_domain`), then rewrites `/x` to `/store/{slug}/x`. The internal slug never appears in the URL; `/store/{slug}/…` on a custom domain 308-redirects to the clean path; `/org/*` is a 404 there. |

`apps/storefront/proxy.ts` caches host→slug lookups per instance for 60 s (including
misses, so a brand-new custom domain can take up to a minute to resolve).
`apps/storefront/lib/host.ts` decides platform host vs custom domain. Cross-origin links
go through `webUrl()` (storefront → web) and `storeSettingsUrl()` (web → storefront).

## Authentication

- **Identity provider:** WorkOS AuthKit. `packages/auth` is a provider-agnostic wrapper
  (`getSession`, `getMobileSession`, `prepareMiddleware`, ...); `providers/workos.ts` is
  the only adapter.
- **Web login** is a magic-code flow (`/api/auth/send-code`, `/api/auth/verify`), rate
  limited per email and IP. The session lives in a sealed cookie shared across the two
  apps (same `WORKOS_COOKIE_PASSWORD`).
- **Mobile** uses WorkOS access tokens as bearer tokens (`/api/mobile/auth/*`);
  `requireMobileUser()` resolves them. "Open on web" mints a one-time handoff ticket
  (`auth_handoff_tickets`) that web redeems into a cookie session.
- **Partner sites** (spiritb.uk) call `/api/partner/*` server-to-server with
  `x-partner-secret`.
- **Storefront shoppers** sign in on a separate WorkOS environment (`SHOPPER_WORKOS_*`;
  `@mcloud/auth/shopper`, pure parts in `shopper-logic`), never the merchant one. Cookie `mc-shopper`,
  host-only. Sign-in is an emailed 6-digit code (`/api/store/[slug]/auth/{code,verify,signout,me}`) or Google
  (`/api/shopper/start` on the shopper's host, then `/api/shopper/{google,callback}` on the platform host and `/api/shopper/ticket` back on a custom domain). On the platform host the cookie holds the WorkOS
  sealed session (works across path-based stores); on a merchant's custom domain it holds a store-scoped HMAC token
  (`s1.`, 30 days, that store only), so a custom domain never receives the global session. Google from a custom domain
  returns through a 60 s single-use ticket (`shopper_handoff_tickets`: user id, email, store id; bound to the minting
  origin and to the browser that started sign-in by a host-only cookie `/api/shopper/start` sets; never a session). Staging never hands off. Identity is the verified email, lowercased;
  `getStoreCustomer(storeId)` maps it to the store's `customers` row (unique on `(store_id, lower(email))`).
  Shoppers see this as their **Reach account**. Before first use each identity accepts Spiritbulb's terms and Reach
  managing the account across the marketplace, once (`shopper_terms_acceptances`, keyed by WorkOS user id, with
  `SHOPPER_TERMS_VERSION` in `lib/shopper-terms-logic.ts`; bump it to ask everyone again). Until then
  `getStoreCustomer` returns null and `/auth/me` reports `needsTerms`. The tick sits under the sign-in form and is
  required for Google and the email code; once sign-in completes the panel posts `/auth/terms` itself (Google
  carries the tick in sessionStorage). Only a session from before the tick sees a compact fallback.
  Shoppers pick a delivery location on the cart (remembered per store in localStorage, `zoneStorageKey`), and
  checkout shows it as one line; the checkout route still reads the zone's rate from the database.
  Guest checkout is a store setting (`settings.checkout.guestCheckout`, General settings; on unless the owner turns it
  off, `lib/guest-checkout-logic.ts`). A guest gives an email, which gets the receipt and order emails; the order joins
  the store's `customers` row for that email (made if missing) and never changes an existing row, since the email is
  unverified. New guest orders are capped at 20 per IP an hour (`_route-ratelimit.ts`, per instance). Checkout asks every shopper for a full name and optional delivery details (building, landmark), stored on `orders.shipping_address` as `{ name, area, address }` (the keys Reach uses; `lib/checkout-details-logic.ts`) and shown to the merchant as Deliver to. With guest checkout off, checkout needs a session. A signed-in shopper always orders as themselves. Read sessions in route handlers and server actions only (refresh
  rewrites the cookie); public store pages learn who is signed in from `/auth/me`, so they stay ISR.
- **Reach shoppers** still use Supabase Auth, sent as a bearer token
  (`@mcloud/db/customer-token`, `requireReachShopper`); this is the only
  place `supabase.auth.getUser()` is meaningful.
  - Shoppers are not in `users`; each has a `reach_shoppers` row.
  - On first sign-in, an old WorkOS Reach buyer with the same *confirmed* email is linked
    (`legacy_user_id`), so their profile and orders carry over (`lib/reach/shop-logic.ts`
    `decideLegacyLink`).
  - At checkout the shopper gets a `customers` row in the Reach store, which holds their order
    history, and one in each store they bought from.
  - Reach vendors and admins stay on WorkOS. A store owner who creates or lists a store from the
    app becomes its vendor without a key (`reach_join_as_owner`). That access lasts as long as
    they can manage the store.
- **Identity continuity:** `AuthUser.id` is the WorkOS `externalId` when set, which holds
  the legacy `auth0|…` id, so existing foreign keys keep matching. Do not remove that
  mapping or `ensureLinked()` until every user is linked.

## Data

Supabase Postgres. `packages/db` exposes the clients; `database.types.ts` is generated
(`npm run sb-typegen -w @mcloud/web`). Hand-written migrations live in `/migrations`
(dated `YYYYMMDD_name.sql`) and are applied manually.

Main tables, grouped:

- **Tenancy:** `orgs`, `org_members`, `org_invites`, `stores`, `store_members`, `store_invites`, `store_join_requests`, `users`
- **Catalog:** `products`, `product_variants`, `collections`, `collection_products`, `services`, `service_packages`
- **Sales:** `orders`, `order_items`, `customers`, `discount_codes`, `payment_links`, `payment_transactions`, `product_reviews`, `wishlists`
- **Site content:** `pages`, `store_themes`, `blog_posts`, `blog_authors`, `store_integrations`, `org_integrations`
- **Plans and money:** `store_subscriptions`, `org_wallets`, `wallet_ledger_entries`, `wallet_topups`, `servers`, `server_billing`
- **Analytics:** `store_analytics`, `store_visits`
- **Admin:** `admin_audit_log` (append-only; RLS on, no grants)
- **Other products:** `nuru_*` (legacy mobile notes and chat; the Nuru web app uses its own Neon database, not Supabase), `reach_*` (Reach vendors/couriers), `trading_apps`, `docs_pages`, `waitlist`, `beta_signups`

**All database access is server-side.** The server client is service-role and bypasses RLS, so
authorization is enforced in route code and server actions (`requireManagedStore` in
`apps/storefront/lib/admin/access.ts`, `requireStoreAccess`, `requireAdmin`), never by the database.
The public anon key must be able to do nothing with tables (see `migrations/20261012b_*`); the browser
Supabase clients exist only for Auth calls, and a test pins the files allowed to import them. See [api.md](api.md) and the security rules in
[AGENTS.md](../AGENTS.md).

## How a public store page renders

1. The proxy resolves the host to a store slug and rewrites to `/store/{slug}/…`.
2. `app/(storefront)/store/[slug]/layout.tsx` loads the store, theme, subscription and nav
   pages (deduplicated per request in `lib/store-queries.ts`) and sets CSS variables from
   the theme.
3. The page loads products, collections, featured items, services and review aggregates,
   and the store's published `pages` row (an ordered list of **sections**).
4. `lib/render-page.ts` renders each section through a **Liquid** template from
   `packages/liquid/themes/<theme>/sections/*.liquid`. If rendering throws, the page falls
   back to the React theme in `packages/themes`, so a template bug cannot take a store down.
5. A visit is counted after the response (`after()`), skipping editor previews.

`packages/verticals` holds the one kind of store, `shop`: its default pages and sections,
and the settings navigation. `stores.type` is constrained to `'shop'`
(`migrations/20261207_one_vertical.sql`); the `ngo` and `events` verticals were removed on
2026-12-07.

## The Editor

Settings → Editor edits a store's theme and sections with a live preview. The preview is
the real storefront in an iframe. A signed preview token (`PREVIEW_SECRET`, `lib/preview.ts`)
lets unsaved values render; `PreviewListener` and `EditorBridge` in the storefront talk to
the editor over `postMessage`. The editor and its preview are the same app and origin, so the
storefront's CSP is `frame-ancestors 'self'` (`next.config.ts`) and messages are accepted only
from that origin.

The preview only displays: every edit is made in the sidebar. `EditorBridge` reports which
section was clicked, outlines the selected one, and blocks navigation; templates take no editing
flag, so the preview renders exactly what a visitor gets (`render-page.test.ts` pins this). One
draft document (theme, every page of the store, `stores.settings`) with undo/redo lives in
`settings/editor/editor-state.ts` (pure, tested); the sidebar and the image picker dispatch into it.
The page being edited is view state, so switching pages never needs a save. Save writes only what
changed: first `savePages` (new, changed and removed pages, validated as a whole by
`pages-save-logic.ts`: Home rules, addresses, the page limit and paid sections; a refusal writes
nothing), then `updateStoreTheme` and `patchStoreSettings`, which merges the changed keys onto the
current row so a setting saved elsewhere meanwhile survives. Pages other than Home render at
`/p/<slug>` through the same `StoreHome` as Home; the preview takes `?page=<slug>` and shows drafts. The preview is
double-buffered (`preview-frame.tsx`): a new draft loads in a hidden frame, gets the unsaved theme,
scroll position and selection replayed, then swaps in. Structural edits are pure functions with
tests (`settings/editor/*-ops.ts`).

## Uploads

Browser → `PUT /api/upload?key=…` (storefront) → Backblaze B2 bucket (`@mcloud/merchant/b2`, S3 API,
written server-side, so the bucket needs no CORS). The key must be `<bucket>/<storeId>/<path>`;
the route checks the caller can manage that store, that the body is a raster image, and its
size (`@mcloud/merchant/upload-key`), then stores it under a unique key (`<tag>-<file name>`). It returns
`{ key, url }`; `url` is what gets saved on the row.

The bucket is private for now (`docs/CLEANUP.md` §3.8), so `url` is
`<origin>/api/media/<key>`: `app/api/media/[...key]` reads the object with the B2 key and
serves it with a one-year immutable cache and a sandboxing CSP. Only raster images under a
valid upload key are served. Set `B2_PUBLIC_URL` once the bucket is public and new uploads link
to B2 directly.

Uploads before 2026-11 went to Cloudflare R2 (`pub-….r2.dev`), which no longer serves them.
Those URLs were left in the database: public pages drop them (`dropRetiredImages()` in
`lib/db-cast.ts` and `lib/store-queries.ts`) and settings asks the merchant to upload them
again (`components/store/retired-image.tsx`). Both use `@mcloud/merchant/retired-images`.
Mobile uploads go to the same bucket from `apps/web` (`lib/mobile-upload.ts`), which therefore needs the `B2_*`
variables too. `POST /api/mobile/upload` (merchant app, Reach store logos) takes `{ file, bucket, path }`; the key
is `<bucket>/<path>.<ext>`, so the path must start with a store the caller can manage (same check as
`/api/upload`). The Reach product-photo route builds its own key after checking the vendor owns the product, and
Reach avatars are `avatars/<userKey>/…` (`avatarKey()`), which only that route writes. Every mobile upload gets a
unique key, and the URL returned is the storefront's `/api/media` (web has none of its own). Photos uploaded to
Supabase Storage before 2026-12 stay there and keep working.

## Mobile apps

The merchant app (`~/mcloud-mobile`) and the Nuru app (`~/nuru-mobile`) live in their own repos. The merchant app
calls `apps/web` `/api/mobile/*` and registers push tokens. The Nuru web app and its API are `apps/nuru`
(see [nuru.md](nuru.md)); the older `/api/mobile/notes` and `/api/mobile/chat` routes (Azure OpenAI or
Anthropic, note chunks in `nuru_note_chunks`) are legacy, kept only until the new mobile app ships.

## Plans and billing

A store's plan (`free`, `hobby`, `pro`) is decided in **one place**: `resolvePlan()` in
`packages/merchant/src/plans.ts`, from the store's `store_subscriptions` rows (highest tier among rows
that are `active` and not past `period_end`; an admin grant has no `period_end`). `getStorePlan(s)` in
`plans-server.ts` loads the rows. Feature gates, the storefront's branding, the settings dashboard,
the org pages and the billing page all go through it.

`stores.is_pro` is a **legacy cache**. Do not read it to decide anything; it drifts (it is a boolean, so
it cannot tell hobby from pro, and several writers set it independently).

The only way a merchant upgrades is the org Billing page (`/org/{org}/billing`), which buys a plan from the
org **wallet** through the `purchase_store_plan` database function. The mobile app has no in-app purchase;
it sends people to that page. Platform admins can grant or revoke a plan in the admin console; a grant is
its own `provider = 'admin'` subscription row. Google Play billing was removed; the
`/api/mobile/stores/[slug]/subscribe` route remains only as a 410 for app builds already in the field.

The way to a paid plan, as a Free shop meets it (SPI-84):

- **Nudges** in store settings (locked tabs, the Editor's refusal, the Account and shell Upgrade links, the
  Overview's monthly orders notice) say the next plan and its price (`nextPlan`, `planPriceLine` in
  `plans.ts`) and link to Billing with `?store=<slug>` (`reachLinks(org, store)`), which lists that store
  first and highlights it.
- **Paying.** A short wallet is a normal step: the row offers an M-PESA top-up for the difference, then
  polls the balance and the top-up's own status (`GET /api/org/{org}/wallet/topup/{id}`), so a cancelled
  or failed prompt is said at once; once the money lands it asks to confirm the plan.
- **Ending.** Plans do not renew by themselves. The Overview says so in the plan's last 7 days and for 30
  days after it lapsed (`planEndNotice`), from the same rows `resolvePlan` reads.

## Other things in `apps/web`

Servers (UpCloud) and the prepaid wallet (PalPluss top-ups, hourly billing), the server panel for apps,
domains and the firewall on a running server (`lib/server-agent`, [server-agent.md](server-agent.md); the agent itself is
Go, `tools/server-agent`; agents dial out to a Cloudflare Worker relay, `tools/agent-relay`, and the platform sends
signed requests through it, so no server opens a port; servers the person already runs are `servers.kind = 'own'`),
the server lifecycle (`lib/server-lifecycle*.ts`: a row is written before its VM exists,
deletes always finish, and a 5-minute reconciler, `lib/server-reconcile*.ts`, acts only on this deployment's
`backend` because staging and production share the database), the Reach
marketplace (`lib/reach`, `/api/mobile/reach`), trading apps, support, and the admin console.

## Admin console

`apps/web/app/admin`, gated by `requireAdmin()`. Screens: Overview (revenue and new-user charts, a "needs attention" queue),
Users, Stores, Store funnel, Subscriptions, Orders, Webhook logs, Audit log, Handoff recovery, and the docs editor.

- **UI kit:** `packages/ui/src/kit/*`, imported as `@mcloud/ui/kit/<name>` (page header, panel, stat strip, badge, table,
  fields, button, notice, icon). It lives in a package so the admin, the org hub and store settings all use it (SPI-57; the
  storefront Content screen is the exceptions, SPI-63). New screens use it rather than ad hoc markup. Screens that fetch on the client let the kit draw loading and failure:
  `SkeletonRows` in a `Table busy`, `Stat loading`, `SkeletonLines`, `LoadError onRetry`. Forms are `Panel` + `Field`/`FormGrid`
  + `SaveBar` (shown when `isDirty(saved, draft)`); destructive actions go through `ConfirmDialog`. Gallery: `/dev-ui/kit` (dev only).
- **One app frame:** `AppShell` (`@mcloud/ui/kit/app-shell`) is the app frame for the admin, the org hub (`org-shell.tsx`)
  and store settings (`settings-shell.tsx`). Each passes a nav model (`ShellNavSection[]`). The admin and the org hub get the
  sidebar, phone drawer and breadcrumb header, with the active item the longest whole-segment match of the URL (`activeNavId`
  in `nav-logic.ts`). Store settings maps the `@mcloud/verticals` model in `settings-nav-logic.ts` and opts into the Reach app's shape instead (`tabs`,
  `footer`, `back`, no crumbs): five places (Home, Orders with a to-deliver count, Products, Store, Account) in the sidebar
  and a bottom tab bar on phones, a Store page (`settings/store`) listing everything else, and "‹ Store" on its pages
  (`placeOf`/`backLinkFor`; design: `docs/superpowers/specs/2026-12-08-reach-shell-design.md`). Always size glyphs with `Icon`: Google's icon font overrides Tailwind
  size classes. Below `md` a `Table` becomes a stack of cards: give each `Td` a `label`, and leave it off the cell that
  identifies the row.
- **The store dashboard is Reach** (store settings in `apps/storefront`, design:
  `docs/superpowers/specs/2026-12-07-reach-dashboard-design.md`). Its look is `app/(merchant)/reach-theme.css`, loaded after
  the copied `globals.css` and overriding the tokens on `:root`/`.dark` (`reach-theme.test.ts` checks WCAG AA for every
  pair); the font is Nunito. `AppShell`'s `logo` prop carries the Reach mark (apps/web keeps the MCloud default). Every link
  out to apps/web (org, billing, sign-in, help) goes through `lib/reach-links.ts`. The nav is the Reach app's tabs and its Store
  tab's groups (`@mcloud/verticals` `nav.ts`). Home (`settings/page.tsx`) talks in sentences from `home-logic.ts`; its data is
  `getStoreOverview` plus the store's own Reach payouts (`@mcloud/merchant/reach-sales`, read only, scoped through the
  store's `reach_vendors` row). Reach-style building blocks are in `@mcloud/ui/kit/reach/*` (Section, Row, Sentence,
  SegmentedControl; `Row` takes `leading` and `action` slots); move other settings pages onto them when you next work on
  them. Brand is labelled **Look** (same URL). **Orders** (`components/store/order-settings.tsx`, design:
  `docs/superpowers/specs/2026-12-08-reach-orders-design.md`) is To do / Done / All: each order's stage, next step and list
  filter come from `order-logic.ts`, whose filters are both evaluated in tests and sent to PostgREST so the two can't drift.
  To do loads uncapped (`listTodoOrders`), the rest page 100 at a time; a change saves at once with Undo in a toast
  (`@mcloud/ui/kit/toast`, mounted in the merchant layout). `?filter=` (Home, Analytics, the org overview) and `?order=<number>`
  (the Reach app's web orders) still land on the right list.
- **Lists are paginated on the server** (orders, users, webhook logs). The URL is the state (`?q=&status=&page=`), 50 per page.
  Pure parsing, links and search sanitising are in `@mcloud/ui/kit/list-query`; `FilterBar` and `Pagination` are the UI.
  Stores and subscriptions are still filtered in the browser because their sets are small and the plan filter is computed.
- **Audit log:** `admin_audit_log` (`migrations/20261023b_admin_audit_log.sql`). Rows are written by `recordAudit()`
  (`lib/audit.ts`; row shape and action names in `lib/audit-logic.ts`) and read at `/admin/audit`. A trigger rejects
  UPDATE and DELETE; RLS is on and `anon`/`authenticated` have no grants.
- **Roles:** changing a role goes through `PATCH /api/admin/users/[id]/role`. Revoking an admin resolves to `client` or
  `customer` from ownership, and the last admin cannot be removed (409).
- **Store funnel** (`/admin/funnel`, SPI-82): how far stores created in the last 30 days got. Step 1 is people whose first
  visit to the storefront's `/start` was in the window (`start_page_visits`, written once per user by the start page,
  `migrations/20261215_start_page_visits.sql`; shown as "Not tracked yet" until that is applied). Steps 2 to 7 are read
  from existing tables for the new stores: created, a product, an active M-Pesa/PayPal/Stripe integration, a page view or
  the checklist's "link shared" flag, a paid order (own store, or a paid Reach payout for its products), a paid plan
  (`store_subscriptions` active or expired). Each later step counts on its own as a share of the stores created; rules in
  `funnel-logic.ts`. Drawn with the kit's `FunnelChart` (`@mcloud/ui/kit/funnel-chart`, geometry in `funnel-chart-logic.ts`):
  one column per step on a shared axis, a soft band between tops for the drop, hover/focus details and a table view;
  preview at `/dev-ui/funnel`.
- **Handoff recovery** (`/admin/handoff-recovery`): lists people who signed in on spiritb.uk but have no `users` row (the handoff
  failed for them) and can email them a link back through Resend. The link is `https://spiritb.uk/go/mcloud?to=%2Forg`.
- **Identity linking:** `ensureLinked()` (`packages/auth/src/providers/workos.ts`) links a WorkOS user to the legacy `auth0|` row
  by email. If linking fails it logs and flags the user (`unlinked`), and `ensureUserRow` will not mirror an unlinked user, so a
  failed link cannot create a duplicate row. `/auth/handoff` also calls `ensureUserRow`.
- **Dev previews:** `/dev-ui` and `/dev-ui/<stores|orders|users|subs|webhooks|recovery|audit|funnel>` render the screens with fixture
  data and no login. They 404 in production.
- **`webhook_logs`** has no writer yet, so the Webhook logs page is empty until a provider callback records into it.

## Google Analytics (apps/web)

GA4, loaded once from `app/layout.tsx` (`components/google-analytics.tsx`, logic in `lib/analytics-logic.ts`). The property id
defaults to the production one; `NEXT_PUBLIC_GA_ID` overrides it. Consent Mode v2: analytics storage is denied until the visitor
accepts the banner (`mng_cookie_ok` in localStorage). `send_page_view` is off and one sanitised `page_view` is sent per route:
only `utm_*`, `gclid` and `ref` survive in the reported URL, so invite tokens and similar never reach Google. `/admin`, `/auth`,
`/callback`, `/invite`, `/dev-login`, `/api` and `/settings` are not tracked. The cross-domain linker covers the platform and
storefront hosts. spiritb.uk has no analytics yet, and storefronts have no per-store analytics beyond `store_analytics`.
