# Caching public store pages

Public store pages (`apps/storefront/app/(storefront)/store/[slug]/**`) are served from the CDN.
A visit that hits the cache never runs a function, which is what Vercel's Active CPU is billed on.
Only a rebuild of a page costs CPU, and it happens at most once per store change.

## How it works

- Every page there is ISR: `export const revalidate = 3600`, plus an empty `generateStaticParams()`.
  The empty list is what makes Next treat a dynamic-param route as cacheable: nothing is prebuilt,
  each page is generated on first visit and then cached.
- Reads use `createPublicClient()` (`@mcloud/db/server`), which never touches `cookies()`.
  `createClient()` reads cookies, and one cookie/header/`searchParams` read anywhere in a page's tree
  makes the whole page dynamic. With the route declared cacheable that fails the request with
  `DYNAMIC_SERVER_USAGE` (a 500), so it is a test failure, not a silent slowdown:
  [`public-cache.test.ts`](../apps/storefront/public-cache.test.ts).
- The layout cannot know the host, so `StoreProvider` works out the custom-domain base path on the
  client (`useSyncExternalStore`). The cached HTML assumes the platform host and corrects on hydration.
- **Every cached page of a store carries one tag, `store:{slug}`.** `getStoreRow` (called by the layout,
  so by every page) is wrapped in `unstable_cache` with that tag, and tags propagate to the page.
  `revalidateTag(tag, { expire: 0 })` therefore rebuilds the whole store on its next visit.
  `revalidatePath` is not used: it matches one URL, and `revalidatePath(path, 'layout')` with a concrete
  store URL does not reach nested pages (verified).
- The Editor preview is the one dynamic route, `store/[slug]/-preview` (`force-dynamic`, `noindex`),
  because unsaved copy arrives in the query string. The leading hyphen cannot collide with a product slug.
  The public home takes no `searchParams`.
- The store view counter is a once-per-session beacon (`StoreViewBeacon` -> `POST /api/store/[slug]/view`),
  because a cached page has no per-visit server render to count.
- **A rebuild reads each thing once.** Pages and `generateMetadata` take the store from `getStoreRow` /
  `getActiveStoreRow` (cached, tagged, public columns only), never their own `stores` query (`public-cache.test.ts`).
  A page loads only the catalogue data its sections read (`SECTION_CATALOG_NEEDS` in `lib/sections.ts`), so an
  About or FAQ page makes no product queries.
- **A cached visit should make no request either.** The layout hands the cart and checkout what they need (theme,
  currency, contact, guest checkout) through `StoreProvider`. Who is signed in comes from `/auth/me`, which the
  browser asks only when the script-readable `mc-shopper-in` hint cookie is present, or once per tab otherwise
  (`shouldAskMe`). The hint is set and cleared with the session cookie and corrected by `/auth/me`; the server
  never trusts it.

## When you write data that visitors see

Purge after the write succeeds:

| From | Call |
|---|---|
| Storefront server action / route, you have the slug | `revalidateStore(slug)` (`lib/revalidate-store.ts`) |
| Storefront, you only have the store id | `await revalidateStoreById(storeId)` |
| Web (`apps/web`) | `await revalidateStorefront(slug)` or `revalidateStorefrontById(id)` (`lib/revalidate-storefront.ts`), which POSTs `/api/revalidate` with `REVALIDATE_SECRET` |

Already wired: product/service/blog actions, theme, store settings, page sections, mobile product CRUD,
branding, store delete/rename, admin status/plan/subscription, and plan purchase.
**Not wired** (these show up within the hour): new product reviews, stock changes from orders, and
anything that writes outside those paths. The hourly `revalidate` is the backstop, not the plan.

Web's call is fire-and-forget; if `REVALIDATE_SECRET` is unset it silently does nothing.

## Platform docs (`mcloud.co.ke/docs`)

`/docs`, `/docs/[slug]` (rows of `docs_pages`) and `/docs/guides/[slug]` (`apps/web/content/guides/*.mdx`,
metadata in `lib/guides.ts`) are static with `revalidate = 3600`. They read through `lib/docs-data.ts`
(`createPublicClient()`), so the same rule as store pages applies: no `cookies()`/`headers()`/`searchParams`
under `app/(marketing)/docs`. Saving in `/admin/docs-editor` calls `revalidatePath("/docs", "layout")` and
purges the sitemap. `/docs/[slug]` builds on first visit, so `next build` doesn't need the DB; guides prerender
at build. Old `/docs?page=<id>` links 308 to `/docs/<id>` (`next.config.ts`). To add a guide: write the `.mdx`,
add its entry to `GUIDES` and its loader to `content/guides/index.ts`; `guides.test.ts` fails if one is missing.

## The order page

`/store/[slug]/orders/[orderNumber]` is where shoppers land after paying. The page is a cached, empty
shell (it lives in the store tree like the cart); the order itself comes from `GET /api/store/[slug]/orders/[orderNumber]`,
which is `no-store` and `noindex`. An order number is treated as a capability: anonymous callers get the
basic view (status, date, total, item names and quantities). Contact, address, delivery fee, tracking and
per-line prices need the signed-in owner (Supabase customer session). The line between the tiers is
`lib/order-view.ts`, pinned by its tests. Sign-in links carry `?next=` so shoppers come back to the order.

## Limits worth knowing

- **Cloudflare sits in front of `mcloud.co.ke` and `spiritb.uk`.** Keep its cache level standard and add no
  "Cache Everything" or Edge TTL rules for HTML: the purge reaches Vercel's cache only, so a Cloudflare copy
  of a store page would look stuck after an edit. Static assets are fine. `REVALIDATE_SECRET` is set on both
  Vercel projects (2026-10-14); web's purge call is rejected by any Cloudflare rule that blocks non-Kenyan IPs,
  because it comes from Vercel's US servers.
- The proxy (`apps/storefront/proxy.ts`) still runs on every request, including ones the CDN would serve:
  custom-domain host lookup and the custom-domain redirect need it. Cheap (cached per instance), not free.
- `/api/store/[slug]/integrations` and `/delivery-zones` are `no-store` on purpose (checkout needs them fresh;
  integrations varies by session). They fire on cart/checkout only.
- 404s are cached too, so a probe of `/store/x/anything` makes a cache entry (storage, not CPU).
- Writes are invalidated from application code. A database trigger -> webhook would catch every writer,
  including manual SQL; it needs a migration and a secret, so it is not done.

## Cloud servers

The servers list reads each cloud server's title, zone, plan, state and public IP from the `servers` row
(`lib/server-cache-logic.ts`), not from UpCloud. The reconcile job refreshes every active row from the one
VM list it already fetches; the list page fetches a row that was never checked before answering, and
refreshes rows older than five minutes after it has answered (`after()`). The server panel, power actions
and renames write what UpCloud just returned. Billing charges only servers cached as `started`, so this
copy is what keeps it right.

## Links on a custom domain

A cached page cannot read the request's host, so the link prefix is decided from the store
(`getStoreLinkBase`, `lib/host.ts` `storeLinkBase`): a store whose custom domain is still served (plan or
grace, `customDomainServed`) is only ever shown there, so its pages render bare links (`/tic-tac`);
every other store, and every staging or development build, renders `/store/<slug>/tic-tac`. React reads
it through `StoreProvider` (and corrects it from the real host in the browser, for the Editor preview);
Liquid templates read `store.base_path`, never `/store/{{ store.slug }}`. A plan change that starts or
stops serving the domain should call `revalidateStore(slug)` so the cached links follow.
