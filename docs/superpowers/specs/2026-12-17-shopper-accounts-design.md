# Shopper accounts on WorkOS, no guest checkout (phase 1: the storefront)

Date: 2026-12-17. Status: draft for approval.

## Intent

Every storefront order belongs to a signed-in shopper. Guest checkout goes away, and shopper sign-in
moves from Supabase Auth to a **new WorkOS environment used only for shoppers**, separate from the
merchant WorkOS that `@mcloud/auth` uses.

Why: guests got lost after paying. They could not find their order again, could not see what
happens next, and store owners often had no way to reach them. An order that always belongs to an
account can always be found by its shopper and followed up by its store. The platform is also
leaving Supabase Auth, and the shopper side is the last user of it on the web.

## Goals

- Checkout requires a signed-in shopper. Signing in happens **inside the store's own checkout**,
  in the store's look, and is as short as possible: "Continue with Google", or an email and a
  6-digit code typed in place. No passwords.
- One shopper identity across all stores. Each store still gets its own `customers` row for that
  shopper, made on first need, as today.
- Works on `app.mcloud.co.ke/store/<slug>` and on merchants' custom domains.
- Every new order is attached to the signed-in shopper's `customers` row in that store, so it
  shows in their account and on their order page.
- Existing shoppers keep their history: identity is the verified email, and `customers` rows are
  already keyed by store and email.

## Non-goals (phase 1)

- The Reach app. It keeps Supabase shopper sign-in (`@mcloud/db/customer-token`,
  `requireReachShopper`, `apps/web/lib/reach/shopper.ts`) until phase 2, when it moves to the same
  shopper WorkOS and Supabase shopper auth is switched off.
- Phone or SMS sign-in.
- Store-branded sign-in emails (WorkOS sends the code email; see "Left to the builder").
- Changes to merchant sign-in.

## Anti-goals

- Mixing shopper and merchant identity. A store owner shopping on another store is a shopper
  there. A shopper session must never satisfy a merchant check or the reverse: different keys,
  cookie and code path.
- A sign-in step that loses sales. At decision time 20 of 32 orders in 90 days were guest
  orders. If signing in takes more than a few seconds for a returning shopper, or makes the
  shopper leave the store's page for anything but Google, the design has failed.
- Breaking the public-page cache. Store pages stay ISR and never read cookies (AGENTS.md).

## Constraints

- **Keys:** `SHOPPER_WORKOS_API_KEY`, `SHOPPER_WORKOS_CLIENT_ID` and
  `SHOPPER_WORKOS_COOKIE_PASSWORD` in the storefront. They are in local `.env.local`. Vercel and
  staging (Dokploy) are being set by the owner. Add the names to `apps/storefront/ENV.md`, and to
  `turbo.json` `tasks.build.env` only if read at build time.
- **The new WorkOS environment:** Google OAuth and Magic Auth enabled. Redirect URIs registered for
  the fixed callback on prod, staging and `localhost:3001`.
- **Custom domains:** WorkOS redirects only to registered URIs, and custom domains cannot all be
  registered. So Google always returns to one fixed callback on the platform host, which hands
  the session to the store's domain with a one-time ticket. Email codes need no redirect and run
  on any host.
- **Public pages are cached:** the shopper's signed-in state reaches the page only from the
  browser, by calling a storefront API route (`/api/store/[slug]/me` or similar), never from a
  server component under `store/[slug]`.
- **Route kinds:** `customer` routes are gated by `getStoreCustomer(` (`scripts/route-kinds.mjs`).
  Keep that function name and signature and change its insides, so every existing customer route
  (account, wishlist, reviews, order page) moves over without edits to its gate.
- **Dependencies:** the WorkOS SDK is declared in `@mcloud/auth`, so the shopper code lives there
  as a separate entry (`@mcloud/auth/shopper`). Phase 2 (web's Reach routes) imports the same
  thing.

## Approaches considered

- **A. WorkOS's hosted sign-in page.** Checkout sends the shopper to a WorkOS-branded page, back
  through the fixed callback and ticket. Least code, but every shopper leaves the store at the
  moment of paying.
- **B. Sign-in built into the store's checkout (chosen).** Email code entirely in the page. Google
  goes out to Google and returns through the fixed callback and ticket. More code to own, but the
  only option that keeps the store's look and a fast path at checkout.
- Reach together with the website was considered and deferred to phase 2. It is a second repo and
  an app release, and the website does not need to wait for it.

## Design

### Identity and session

- `@mcloud/auth/shopper` (new entry in `packages/auth`) wraps a WorkOS client built from the
  `SHOPPER_WORKOS_*` keys only. It offers:
  - send a code;
  - verify a code;
  - the Google authorization URL;
  - exchange the Google code;
  - read, refresh and clear the session cookie.
- The session is WorkOS's sealed session in a host-only, httpOnly, `SameSite=Lax`, `Secure` (except
  on localhost) cookie with its own name (e.g. `mc-shopper`), never `wos-session`. On
  `app.mcloud.co.ke` one cookie covers every path-based store. A custom domain has its own.
- The shopper's identity is the WorkOS user's **verified email**, lowercased. `getStoreCustomer`
  reads it from the shopper session instead of Supabase, and keeps its contract: it returns the
  store's `customers` row for that email, creating it unless `{ create: false }`.
- Rows are unique per store and email in the live database (`customers_store_id_email_key`, not
  in `migrations/`; checked 17 Dec 2026). There were 44 rows, no duplicates and no case variants.
  Builder's call (decided in review):
  - match on `lower(email)`;
  - add a migration that replaces the index with a unique `(store_id, lower(email))`, which the
    live data allows;
  - store new emails lowercased.

### Signing in

- **Email code, any host:**
  1. `POST /api/store/[slug]/auth/code` with an email asks WorkOS to send a code.
  2. `POST /api/store/[slug]/auth/verify` with the email and code authenticates and sets the
     cookie on the current host.
  3. Both are rate-limited per IP like the order lookups.
- **Google:**
  1. The shopper is sent to `GET <platform host>/api/shopper/google?return=<url>`.
  2. That builds the authorization URL with signed `state` (return URL plus a nonce) and sends
     them to Google.
  3. The callback (`/api/shopper/callback`) exchanges the code.
  4. If `return` is on the platform host, it sets the cookie and redirects back.
  5. If `return` is a custom domain, it stores a one-time ticket and redirects to
     `https://<domain>/api/shopper/ticket?t=...`. That route redeems the ticket and sets the
     cookie on that domain.
  - The ticket is random, single use, expires in 60 seconds, and stores the sealed session (or what
    is needed to rebuild it) server-side in a new table, with a `migrations/` file.
  - `return` is accepted only for the platform host or a domain that is an active store's
    `custom_domain`. Anything else falls back to the platform host (no open redirect).
- **Sign out:** `POST /api/store/[slug]/auth/signout` clears the cookie on this host.

### Checkout

- The checkout page asks for sign-in before payment when there is no session: a panel with
  "Continue with Google" and an email field, then the 6-digit code in place. The cart is kept
  (it is already in localStorage). After Google the shopper returns to checkout.
- Once signed in, the form shows the shopper's email (not editable) and asks only what payment
  and delivery need: M-Pesa phone, the code for manual M-Pesa, WhatsApp optional.
- `POST /api/store/[slug]/checkout` becomes a `customer` route:
  - It refuses with 401 without a session.
  - It attaches the order to `getStoreCustomer(storeId)` (created if missing) instead of matching
    a guest by phone.
  - The order's `customer_email` is the verified email. The phone stays as the order's contact.
  - Re-pricing, stock, delivery and idempotency rules are unchanged.
  - `guestCustomerMatch` and the guest upsert are removed from `lib/orders.ts`.
  - Builder's call (decided in review): checkout copies the phone and WhatsApp onto the
    shopper's `customers` row **only where those fields are empty**, never overwriting. Identity is
    now verified, but overwriting would still let one checkout change contact details the store
    relies on.
- Builder's call (decided in review): **submitting an M-Pesa code and paying stay public, keyed on
  the order number.** Old guest orders must still be payable, the routes are already
  rate-limited, and the money rules (amount from the stored order, provider confirmation) don't
  depend on who calls.

### Order page and account

- The order page keeps its two views. The signed-in owner of an order sees the full detail; anyone
  else with the link sees the basic view. The basic view is kept so links in emails and old guest
  orders still work, and it is already rate-limited.
- Account login and register pages become one "Sign in" page with the same Google and email code
  panel. Passwords and the Supabase sign-up code flow go. The account dashboard, wishlist and
  reviews keep working through `getStoreCustomer`.
- `CustomerAuthContext` keeps its role for the browser (who is signed in, sign out), backed by the
  `me` route instead of the Supabase browser client. `store-nav`, `WishlistContext`,
  `WishlistButton` and the classic theme's `ReviewsSection` change only as far as the context's
  shape changes. Keep the context's file path: `packages/themes` imports it by relative path
  (AGENTS.md "Known traps").

### What goes

- The storefront's use of `@mcloud/db/customer-client` and `customer-server`, the password and
  sign-up code UI (`VerifyEmailCode`, register), and Supabase calls in `CustomerAuthContext`.
- `browser-db.test.ts` is updated to the new allowed importers.
- `customer-client`/`customer-server` stay in `@mcloud/db` only if something else still imports
  them (Reach uses `customer-token`, which stays for phase 2).

### Moving existing shoppers over

- The switch signs everyone out once. A shopper signs in again with Google or an email code.
  Their verified email finds their existing `customers` rows, so history, wishlist and reviews
  carry over. No data migration.
- Orders placed as a guest under the same email show in that shopper's account (`ownsOrder` already
  matches by email when the order has no matching `customer_id`). Guest orders whose
  `customer_id` points at a phone-matched row with another email do not. Accepted: those shoppers
  never had an account.

## Testing

- Pure logic in `*-logic.ts` with sibling tests:
  - return-URL validation;
  - ticket expiry and single use;
  - the checkout's session requirement;
  - the order-to-customer attach.
- `public-cache.test.ts` and `browser-db.test.ts` stay green. Add a test that no file under
  `store/[slug]` imports `@mcloud/auth/shopper` server code.
- Manual run on `spiritb` with `/run-mcloud`:
  - email-code sign-in at checkout, order placed, order page shows full detail;
  - Google on the platform host;
  - sign out.
- Custom-domain handoff (decided in review):
  - Staging shares the production database and never redirects to custom domains
    (`lib/host.ts`). **Staging does not hand off**: its Google callback serves the platform host
    only.
  - A ticket is valid only on the environment that made it. Each ticket row records its origin,
    and redemption checks it.
  - The handoff is tested on production with a test domain attached to `spiritb`, never a client's
    domain.
  Log it in `docs/test-runs/`.

## Left to the builder

- Cookie name, ticket table name and shape, and the `me` route's exact payload.
- Whether the sealed session or a fresh session is minted at ticket redemption, provided the
  ticket never carries the session in the URL.
- Copy for the sign-in panel. Store-branded code emails (WorkOS custom email delivery through
  `@mcloud/mail`) are a possible follow-up, not phase 1.
