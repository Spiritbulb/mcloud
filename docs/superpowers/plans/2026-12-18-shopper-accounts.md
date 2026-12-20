# Shopper accounts on WorkOS (phase 1: the storefront) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every storefront order belongs to a signed-in shopper. Shoppers sign in inside the store's checkout with Google
or an emailed 6-digit code, on a WorkOS environment used only for shoppers; guest checkout and Supabase shopper auth
leave the storefront.

**Architecture:** A new `@mcloud/auth/shopper` entry wraps a WorkOS client built only from `SHOPPER_WORKOS_*` and keeps
the sealed session in a host-only `mc-shopper` cookie. `getStoreCustomer` keeps its signature but reads that session,
so every `customer` route moves over unedited. Email codes run on any host through `/api/store/[slug]/auth/*`; Google
always returns to one platform-host callback, which hands the session to a custom domain with a 60-second, single-use
ticket stored server-side. The browser learns who is signed in only from `/api/store/[slug]/auth/me`, so public pages
stay ISR.

**Tech Stack:** Next 16 App Router route handlers, React 19, `@workos-inc/node` 10.14 (already in `@mcloud/auth`),
Supabase service-role client, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-17-shopper-accounts-design.md`

## Global Constraints

- Shopper and merchant identity never mix: shopper code reads only `SHOPPER_WORKOS_API_KEY`, `SHOPPER_WORKOS_CLIENT_ID`,
  `SHOPPER_WORKOS_COOKIE_PASSWORD`, never `WORKOS_*`, and never uses the `wos-session` cookie or `providers/workos.ts`.
- Cookie: name `mc-shopper`, host-only (no `domain`), `httpOnly`, `SameSite=Lax`, `Secure` except on localhost /
  127.0.0.1, `path=/`, `maxAge` 30 days.
- Identity is the WorkOS user's **verified** email, lowercased. A user whose `emailVerified` is false is not signed in.
- Nothing under `app/(storefront)/store/[slug]` reads cookies/headers or imports `@mcloud/auth/shopper` (AGENTS.md,
  `public-cache.test.ts`).
- `getStoreCustomer(storeId, { create = true } = {}): Promise<StoreCustomer | null>` keeps its name, signature and
  contract. `CustomerAuthContext.tsx` keeps its path (`packages/themes` imports it relatively).
- Route kinds: checkout becomes `customer`; sign-in routes are `public — <reason>`. Keep `scripts/route-kinds.mjs`'s
  `customer` gate as is; only update its comment.
- Tickets: random, single use, expire in 60 seconds, never carry the session in the URL, record the origin that made
  them and redeem only there. Staging never hands off.
- `return` is accepted only for the platform origin or an active store's `custom_domain`; anything else falls back to
  the platform host.
- Checkout copies phone and WhatsApp onto the shopper's `customers` row **only where empty**. M-Pesa code submission and
  payment routes stay public, keyed on the order number (unchanged).
- Schema changes start as files in `migrations/`. Applying them touches the live database that prod and staging share:
  ask the user before `npm run db:migrate`.
- Match each file's indentation and quote style (storefront routes 4-space no semicolons; `lib/orders.ts` 2-space;
  `packages/auth` 4-space). Tests are `node:test` + `assert/strict`, run with
  `node --import ../../scripts/ts-resolve.mjs <file>` from the workspace dir.
- Commits: `type(scope): summary`, no `Co-Authored-By`. Only `feat`/`fix` subjects become release notes, so write them
  for merchants.

## Review Focus

- **A ticket redeemed on a different domain than it was made for** (an attacker relays a victim's ticket URL to their
  own store's domain): must fail. `ticketUsable` checks the request host against the stored return URL (Task 4 test).
- **Two first requests for the same shopper in one store at once** (checkout and the account page racing): the second
  insert hits the unique index and must re-read the row, not return null and 401 the checkout (Task 2 test pins the
  23505 retry).
- **Mixed-case emails already in `customers` from other writers** (Reach, merchant-created customers): the lookup must
  still find them, so it is case-insensitive and LIKE-escaped, and `a_b@x.co` must not match `axb@x.co` (Task 2 test).
- **An expired access token in a still-valid cookie** (shopper returns after 10 minutes): `getShopperSession` must
  refresh, not sign them out mid-checkout (Task 1 test on `sessionOutcome`).
- **A shopper with a stale cart who signs in with Google**: they must come back to the same checkout URL on the same
  host, cart intact (Task 4 return-URL tests: path and query preserved; Task 7 manual run).

---

### Task 1: `@mcloud/auth/shopper`

**Files:**
- Create: `packages/auth/src/shopper-logic.ts`, `packages/auth/src/shopper-logic.test.ts`
- Create: `packages/auth/src/shopper.ts`, `packages/auth/src/shopper-imports.test.ts`
- Modify: `packages/auth/package.json` (export `"./shopper": "./src/shopper.ts"`)
- Modify: `apps/storefront/ENV.md` (the three `SHOPPER_WORKOS_*` names, under a "Shopper sign-in (separate WorkOS
  environment)" heading, names only). They are read at request time only, so `turbo.json` is unchanged.

**Interfaces:**
- Produces (`shopper-logic.ts`, pure, no Next imports):
  - `SHOPPER_COOKIE = 'mc-shopper'`, `SHOPPER_STATE_COOKIE = 'mc-shopper-state'`
  - `shopperCookieOptions(host: string): { httpOnly: true; sameSite: 'lax'; secure: boolean; path: '/'; maxAge: number }`
  - `normalizeShopperEmail(raw: unknown): string | null` (trim, lowercase, one `@`, a dot in the domain, ≤ 254 chars)
  - `signState(p: { returnTo: string; nonce: string; exp: number }, secret: string): string` (base64url JSON + `.` +
    base64url HMAC-SHA256)
  - `readState(state: string, secret: string, nowMs: number): { returnTo: string; nonce: string } | null`
  - `sessionOutcome(auth: { authenticated: boolean; reason?: string }): 'ok' | 'refresh' | 'signed-out'`
    (`'refresh'` only for reason `'invalid_jwt'`)
- Produces (`shopper.ts`, server only):
  - `type ShopperSession = { userId: string; email: string }`
  - `sendShopperCode(email: string): Promise<void>`
  - `verifyShopperCode(email: string, code: string): Promise<{ sealedSession: string } | null>`
  - `googleAuthorizationUrl(o: { redirectUri: string; state: string }): string` (provider `GoogleOAuth`)
  - `exchangeGoogleCode(code: string): Promise<{ sealedSession: string } | null>`
  - `getShopperSession(): Promise<ShopperSession | null>`
  - `setShopperCookie(res: NextResponse, sealedSession: string, host: string): void`
  - `clearShopperCookie(res: NextResponse, host: string): void`
  - `shopperStateSecret(): string` (the cookie password, for `signState`/`readState`)
  - `class ShopperAuthNotConfigured extends Error` (thrown when any `SHOPPER_WORKOS_*` is missing; routes map it to 503)

- [ ] **Step 1: Write the failing tests** in `shopper-logic.test.ts`:
  - `shopperCookieOptions('localhost:3001').secure === false`, `shopperCookieOptions('app.mcloud.co.ke').secure === true`,
    neither has a `domain` key, `maxAge === 60 * 60 * 24 * 30`.
  - `normalizeShopperEmail('  Jane@Example.COM ') === 'jane@example.com'`; `null` for `''`, `'jane'`, `'a@b'`, `42`,
    and a 255-char address.
  - `readState(signState(p, 's'), 's', p.exp - 1)` deep-equals `{ returnTo, nonce }`; `null` with secret `'t'`, at
    `p.exp + 1`, with one character of the payload changed, and for `'garbage'`.
  - `sessionOutcome({ authenticated: true }) === 'ok'`, `({ authenticated: false, reason: 'invalid_jwt' }) === 'refresh'`,
    `({ authenticated: false, reason: 'no_session_cookie_provided' }) === 'signed-out'`.

  And `shopper-imports.test.ts` (copy the `reachable()` walker from `standalone-imports.test.ts`): from `shopper.ts`,
  no reachable file imports `@mcloud/db`, `./index`, `./server`, `./providers/workos` or `@workos-inc/authkit-nextjs`, and
  no reachable source matches `/process\.env\.WORKOS_/` or `'wos-session'`.
- [ ] **Step 2: Run them to verify they fail**
  Run: `cd packages/auth && node --import ../../scripts/ts-resolve.mjs src/shopper-logic.test.ts`
  Expected: FAIL, module not found.
- [ ] **Step 3: Implement `shopper-logic.ts`** (`node:crypto` `createHmac`, `timingSafeEqual` on equal-length buffers).
- [ ] **Step 4: Implement `shopper.ts`.** Lazily build `new WorkOS(SHOPPER_WORKOS_API_KEY, { clientId })` on first use.
  Verify/exchange call `authenticateWithMagicAuth` / `authenticateWithCode` with
  `session: { sealSession: true, cookiePassword }` and return `null` on any thrown error or when `user.emailVerified`
  is false. `getShopperSession` reads `mc-shopper` with `cookies()`, `loadSealedSession(...).authenticate()`, applies
  `sessionOutcome`; on `'refresh'` calls `.refresh({ cookiePassword })` and writes the new sealed session with
  `(await cookies()).set(...)` inside `try` (it throws outside a route handler; the session is still returned).
  Returns `{ userId: user.id, email: normalizeShopperEmail(user.email) }`, or `null` if unverified.
- [ ] **Step 5: Run the tests and `npx tsc -p packages/auth --noEmit`** (or the workspace `typecheck`). Expected: PASS.
- [ ] **Step 6: Commit**
  `git commit -m "feat(auth): shopper sign-in on its own WorkOS environment"`

### Task 2: Shopper session behind `getStoreCustomer`, plus the email-code routes

**Files:**
- Create: `migrations/20261218_customers_lower_email_unique.sql`
- Create: `apps/storefront/lib/customer-auth-logic.ts`, `apps/storefront/lib/customer-auth-logic.test.ts`
- Modify: `apps/storefront/lib/customer-auth.ts`, `apps/storefront/lib/customer-provisioning.test.ts`
- Modify: `apps/storefront/app/api/store/_route-ratelimit.ts` and its test
- Create: `apps/storefront/app/api/store/[slug]/auth/{code,verify,signout,me}/route.ts`
- Modify: `apps/storefront/public-cache.test.ts`, `scripts/route-kinds.mjs` (comment on `customer` only)

**Interfaces:**
- Consumes: Task 1's `getShopperSession`, `sendShopperCode`, `verifyShopperCode`, `setShopperCookie`,
  `clearShopperCookie`, `normalizeShopperEmail`, `ShopperAuthNotConfigured`.
- Produces:
  - `exactIlike(value: string): string` (escapes `\`, `%`, `_` with `\`)
  - `getStoreCustomer` unchanged in signature; `StoreCustomer = { id: string; email: string }` with `email` lowercased.
  - Rate limits: `allowShopperCode(ip: string, email: string): boolean` (counts every send: 5 per email and 20 per IP
    per 15 min); `shopperVerifyBlocked(ip: string): boolean` and `recordShopperVerifyMiss(ip: string): void`
    (misses only, 30 per IP per 15 min, like order lookups).
  - Routes (all `Cache-Control: no-store`, all 404 when `getActiveStoreId(slug)` is null, 503 on
    `ShopperAuthNotConfigured`):
    - `POST auth/code` `{ email }` → 400 `{ error: 'Enter a valid email address.' }` | 429 | 204 (WorkOS errors are
      logged and still answer 204, so the route reveals nothing about accounts).
    - `POST auth/verify` `{ email, code }` → 400 `{ error: 'That code is wrong or has expired.' }` (records a miss) |
      429 | 200 `{ email }` with the cookie set.
    - `POST auth/signout` → 204, cookie cleared.
    - `GET auth/me` → 200 `{ email: string | null }`. Session only, never creates a `customers` row.

- [ ] **Step 1: Write the migration.** Lowercase existing emails (`update customers set email = lower(email) where
  email <> lower(email)`), drop `customers_store_id_email_key` (`alter table ... drop constraint if exists`, then
  `drop index if exists` for whichever it is live), `create unique index customers_store_id_lower_email_key on
  public.customers (store_id, lower(email))`. One transaction.
- [ ] **Step 2: Write the failing tests.**
  - `customer-auth-logic.test.ts`: `exactIlike('a_b%c\\d@x.co') === 'a\\_b\\%c\\\\d@x.co'`; `exactIlike('jane@x.co')`
    unchanged.
  - Extend `customer-provisioning.test.ts`: `getStoreCustomer` source calls `getShopperSession(`, uses
    `.ilike('email', exactIlike(`, never `.eq('email'`, never imports `@mcloud/db/customer-server`, and on an insert
    error with `isUniqueViolation(` it re-selects (the select call appears after the insert). Keep the existing
    `create`-guard test.
  - `_route-ratelimit.test.ts`: the 6th `allowShopperCode('1.1.1.1', 'a@x.co')` in a window is false while
    `allowShopperCode('1.1.1.1', 'b@x.co')` is true; the 21st from one IP across emails is false;
    `shopperVerifyBlocked` is true after 30 misses.
  - `public-cache.test.ts`: add a test that no file in the public tree (same walk and `EXEMPT`) imports
    `@mcloud/auth/shopper` or `@/lib/customer-auth`.
- [ ] **Step 3: Run them to verify they fail.** `cd apps/storefront && node --import ../../scripts/ts-resolve.mjs lib/customer-auth-logic.test.ts` (and the others). Expected: FAIL.
- [ ] **Step 4: Implement.** `getStoreCustomer`: session → lookup with `.ilike` → if none and `create`, insert with the
  lowercased email; on `isUniqueViolation` (import from `@/lib/orders`) re-run the lookup. The four routes as in
  Interfaces; IP from `x-forwarded-for` first entry, then `x-real-ip`, as the order route does. Route-kind lines:
  `public — shopper sign-in: sends a code to the address given, rate-limited` / `public — shopper sign-in: checks a code
  with WorkOS, rate-limited` / `public — clears the caller's own shopper cookie` / `public — returns only the caller's
  own shopper email from their cookie`.
- [ ] **Step 5: Run the storefront tests** `npm test -w @mcloud/storefront`. Expected: PASS.
- [ ] **Step 6: Commit** `git commit -m "feat(storefront): shoppers sign in with an emailed code"` (include the migration).

### Task 3: Browser auth context and the sign-in panel

**Files:**
- Modify: `apps/storefront/contexts/CustomerAuthContext.tsx`, `apps/storefront/app/(storefront)/store/[slug]/layout.tsx`
  (pass `storeSlug` to the provider)
- Create: `apps/storefront/components/store/ShopperSignIn.tsx`
- Modify: `apps/storefront/app/(storefront)/store/[slug]/account/login/page.tsx`, `account/layout.tsx`
  (`PUBLIC_PATHS` stays `['/login', '/register']`)
- Replace: `account/register/page.tsx` with a client page that `router.replace(href('/account/login'))`, keeping `?next`
- Delete: `apps/storefront/components/store/VerifyEmailCode.tsx` (grep first: only login/register use it)
- Modify only as the context shape requires: `contexts/WishlistContext.tsx`, `components/store/WishlistButton.tsx`,
  `components/store/store-nav.tsx`, `account/dashboard/page.tsx`, `packages/themes/src/classic/ReviewsSection.tsx`
- Modify: `apps/storefront/browser-db.test.ts` (expect `[]`)

**Interfaces:**
- Consumes: Task 2's `auth/me`, `auth/code`, `auth/verify`, `auth/signout` (called at `${STORE_API}/store/${slug}/auth/*`,
  same-origin, from `@/lib/api-base`).
- Produces:
  - `CustomerAuthProvider({ storeSlug, children })`
  - `useCustomerAuth(): { user: { email: string } | null; loading: boolean; refresh(): Promise<void>;
    sendCode(email: string): Promise<{ error: string | null }>; verifyCode(email: string, code: string):
    Promise<{ error: string | null }>; signOut(): Promise<void> }`
  - `<ShopperSignIn returnTo?: string; onSignedIn?: () => void />`: "Continue with Google" (an `<a>` to
    `${platformOrigin()}/api/shopper/google?return=${encodeURIComponent(returnTo ?? window.location.href)}`), an email
    field, then a 6-digit code field in place with "Send a new code" and "Use a different email". Styled with the
    store's `--sf-*` tokens, no fixed colours (`no-fixed-colours.test.ts`).

- [ ] **Step 1: Update `browser-db.test.ts` to expect `[]`** and run it. Expected: FAIL (the context still imports
  `customer-client`).
- [ ] **Step 2: Rewrite the context** on `fetch` to the four routes; `user` loads from `me` on mount and after
  verify/sign-out. No Supabase import.
- [ ] **Step 3: Build `ShopperSignIn`, the merged login page** (title "Sign in", the panel, then
  `router.replace(next ?? href('/account/dashboard'))` via the layout once `user` is set), **the register redirect,
  and fix the consumers** (`user.email` keeps working; drop uses of `session`, `signIn`, `signUp`, `refreshUser`).
- [ ] **Step 4: Run** `npm test -w @mcloud/storefront` and `npx turbo run typecheck --filter=@mcloud/storefront --filter=@mcloud/themes`.
  Expected: PASS, including `browser-db.test.ts`.
- [ ] **Step 5: Commit** `git commit -m "feat(storefront): one sign-in page for shoppers, no passwords"`

### Task 4: Google sign-in and the custom-domain handoff

**Files:**
- Create: `migrations/20261218b_shopper_handoff_tickets.sql`
- Create: `apps/storefront/lib/shopper-return-logic.ts`, `apps/storefront/lib/shopper-return-logic.test.ts`
- Create: `apps/storefront/lib/shopper-ticket-logic.ts`, `apps/storefront/lib/shopper-ticket-logic.test.ts`
- Create: `apps/storefront/lib/shopper-ticket.ts`
- Create: `apps/storefront/app/api/shopper/{google,callback,ticket}/route.ts`
- Modify: `packages/db/src/database.types.ts` (regenerated after the migration is applied)

**Interfaces:**
- Consumes: Task 1's `googleAuthorizationUrl`, `exchangeGoogleCode`, `setShopperCookie`, `signState`, `readState`,
  `shopperStateSecret`, `SHOPPER_STATE_COOKIE`; `platformOrigin()`, `isPlatformHost()` from `@/lib/host`;
  `isStaging` from `@mcloud/merchant/deploy-env`.
- Produces:
  - `parseReturn(raw: string | null): URL | null` (http/https only)
  - `decideReturn(url: URL | null, ctx: { platformOrigin: string; domainSlug: string | null; allowCustomDomains: boolean }): { url: string; handoffHost: string | null }`
    - `null` → `${platformOrigin}/`, no handoff
    - `url.origin === platformOrigin` → `url.href`, no handoff
    - `https:` and `domainSlug` and `allowCustomDomains` → `url.href`, `handoffHost = url.host`
    - `domainSlug` and not `allowCustomDomains` (staging) → `${platformOrigin}/store/${domainSlug}${url.pathname === '/' ? '' : url.pathname}${url.search}`, no handoff
    - anything else → `${platformOrigin}/`
  - `TICKET_TTL_MS = 60_000`; `ticketHash(token: string): string` (sha256 hex);
    `ticketUsable(row: { origin: string; return_url: string; expires_at: string }, ctx: { origin: string; host: string; nowMs: number }): boolean`
  - `createTicket(sealedSession: string, returnUrl: string, origin: string): Promise<string>` (32 random bytes,
    base64url; stores only the hash; deletes rows expired over an hour ago first)
  - `redeemTicket(token: string, origin: string, host: string): Promise<{ sealedSession: string; returnUrl: string } | null>`
    — one `delete … eq('token_hash') … select()` so two redemptions cannot both succeed, then `ticketUsable`.
  - Table `public.shopper_handoff_tickets(token_hash text primary key, sealed_session text not null, return_url text
    not null, origin text not null, expires_at timestamptz not null, created_at timestamptz not null default now())`,
    RLS enabled with no policies (service role only), index on `expires_at`.

- [ ] **Step 1: Write the migration** as above.
- [ ] **Step 2: Write the failing tests.**
  - `shopper-return-logic.test.ts` with `platformOrigin = 'https://app.mcloud.co.ke'`:
    `https://app.mcloud.co.ke/store/spiritb/checkout?x=1` stays and has no handoff; `https://shop.example.com/checkout?x=1`
    with `domainSlug 'spiritb'` hands off to `shop.example.com` with path and query kept; the same on staging gives
    `https://app.mcloud.co.ke/store/spiritb/checkout?x=1`; `http://shop.example.com/` (not https) falls back;
    `https://evil.example/` with `domainSlug null` falls back to `https://app.mcloud.co.ke/`;
    `parseReturn('javascript:alert(1)') === null`; `parseReturn('//evil.example')` is `null`.
  - `shopper-ticket-logic.test.ts`: usable at `expires_at - 1 ms` with matching origin and host; not usable at
    `expires_at`, with origin `https://staging…`, or with host `other.example.com`; `ticketHash` is deterministic and
    not the token.
  - Source pin in the same file: `shopper-ticket.ts`'s `redeemTicket` calls `.delete()` and never `.update(`, and
    `createTicket` stores `ticketHash(` (not the raw token).
- [ ] **Step 3: Run them to verify they fail.** Expected: FAIL, modules missing.
- [ ] **Step 4: Implement the logic, `shopper-ticket.ts` and the three routes.**
  - `google` (`public — starts shopper Google sign-in; return URL validated against active store domains`): off the
    platform host, 307 to the same path and query on `platformOrigin()`. Otherwise parse `return`; when its origin is not
    the platform's, look up `stores` with `custom_domain = host` and `is_active = true`; `decideReturn` with
    `allowCustomDomains: !isStaging(process.env.NEXT_PUBLIC_DEPLOY_ENV)`; random nonce in `SHOPPER_STATE_COOKIE`
    (httpOnly, Lax, 10 min); state `{ returnTo: decided.url, nonce, exp: now + 10 min }`; redirect to Google with
    `redirectUri = ${platformOrigin()}/api/shopper/callback`.
  - `callback` (`public — OAuth callback; state is signed and bound to a nonce cookie`): `readState` and the nonce must
    match the cookie, else redirect to `${platformOrigin()}/`. Exchange the code; on failure redirect to `returnTo`
    unchanged. Re-derive `handoffHost` from `returnTo` (host ≠ platform host); none → set cookie, redirect to `returnTo`;
    else `createTicket(sealed, returnTo, platformOrigin())` and redirect to `https://${host}/api/shopper/ticket?t=${token}`.
    Clear the state cookie either way.
  - `ticket` (`public — redeems a single-use 60 s handoff ticket for this host`): `redeemTicket(t, platformOrigin(), host)`;
    success → set cookie on this host, redirect to `returnUrl`; failure → redirect to `/`. Headers `no-store` and
    `Referrer-Policy: no-referrer`.
- [ ] **Step 5: Run** `npm test -w @mcloud/storefront`. Expected: PASS.
- [ ] **Step 6: Ask the user before applying both migrations** (`npm run db:status`, then `npm run db:migrate`; it
  changes the live database prod and staging share), then `npm run sb-typegen -w @mcloud/web` and drop any casts added
  for the new table.
- [ ] **Step 7: Commit** `git commit -m "feat(storefront): shoppers sign in with Google, on custom domains too"`

### Task 5: Checkout requires a signed-in shopper

**Files:**
- Create: `apps/storefront/lib/checkout-customer-logic.ts`, `apps/storefront/lib/checkout-customer-logic.test.ts`
- Create: `apps/storefront/lib/checkout-session.test.ts`
- Modify: `apps/storefront/lib/orders.ts`; delete `apps/storefront/lib/guest-customer.test.ts`
- Modify: `apps/storefront/app/api/store/[slug]/checkout/route.ts`
- Modify: `apps/storefront/app/(storefront)/store/[slug]/checkout/page.tsx`
- Modify: `packages/themes/src/types.ts`, `packages/themes/src/classic/CheckoutPage.tsx`

**Interfaces:**
- Consumes: `getStoreCustomer`, `StoreCustomer` (Task 2); `useCustomerAuth`, `ShopperSignIn` (Task 3).
- Produces:
  - `type CheckoutContact = { mpesaPhone: string | null; whatsapp: string | null }`
  - `normalizeContact(raw: { mpesaPhone?: unknown; whatsapp?: unknown } | undefined): CheckoutContact` (trimmed, `''` → null;
    WhatsApp falls back to the phone)
  - `contactBackfill(row: { mpesa_phone: string | null; whatsapp_number: string | null }, c: CheckoutContact): { mpesa_phone?: string; whatsapp_number?: string }`
  - `CreateOrderInput` replaces `guest` with `customer: StoreCustomer` and `contact: CheckoutContact`. The order gets
    `customer_id = customer.id`, `customer_email = customer.email`, `customer_phone = contact.mpesaPhone`,
    `metadata.mpesa_phone`/`whatsapp_number` from `contact`.
  - Checkout body: `{ lines, contact: { mpesaPhone?, whatsapp? }, paymentMethod, idempotencyKey, deliveryZoneId? }`;
    any `email` in it is ignored. 401 `{ error: 'Sign in to place your order.' }` without a session.
  - `GuestDetails` loses `email`. `CheckoutPageProps` gains `shopperEmail: string | null` and `signInPanel?: React.ReactNode`.

- [ ] **Step 1: Write the failing tests.**
  - `checkout-customer-logic.test.ts`: `contactBackfill({ mpesa_phone: null, whatsapp_number: '' }, { mpesaPhone: '2547…1', whatsapp: '2547…1' })`
    fills both; with `mpesa_phone: '2547…9'` it returns no `mpesa_phone`; an all-null contact returns `{}`;
    `normalizeContact({ mpesaPhone: ' 0712 ', whatsapp: '' })` gives `{ mpesaPhone: '0712', whatsapp: '0712' }`.
  - `checkout-session.test.ts` (source pins on the route): first line is `// @route-kind: customer`; it calls
    `getStoreCustomer(storeId)` and returns `status: 401` before `createOrderWithPayment(`; it never reads
    `guest` or `.email` from the body; it no longer sends `Access-Control-Allow-Origin`. On `lib/orders.ts`:
    no `guestCustomerMatch`, no `.from('customers').insert(`, and the backfill update is filtered by `store_id` and by
    the field being empty (`.or(` with `is.null`), so a concurrent fill is never overwritten.
- [ ] **Step 2: Run them to verify they fail.** Expected: FAIL.
- [ ] **Step 3: Implement `checkout-customer-logic.ts`, then `orders.ts`** (drop the guest block and
  `guestCustomerMatch`; read the customer row's phone/WhatsApp, apply `contactBackfill` with one conditional update per
  field). Order totals, idempotency and the unique-violation retry are unchanged.
- [ ] **Step 4: Change the route**: marker `// @route-kind: customer`, remove the CORS headers and `OPTIONS`, session
  check right after the store lookup (before any pricing work), pass `customer` and `normalizeContact(body.contact)`.
  Update the header comment: no guest checkout.
- [ ] **Step 5: Change the UI.** The theme renders `signInPanel` in place of the contact and payment form while
  `shopperEmail` is null, keeping the order summary; once signed in it shows "Signed in as {email}" (not editable) and
  removes the email input and its validation. The container passes `shopperEmail={user?.email ?? null}` and
  `signInPanel={<ShopperSignIn />}`, sends `contact` instead of `guest`, and on a 401 calls `refresh()` and throws
  `'Sign in to place your order.'`. `checkoutFingerprint` gets `contact`.
- [ ] **Step 6: Run** `npm test -w @mcloud/storefront` and
  `npx turbo run typecheck lint --filter=@mcloud/storefront --filter=@mcloud/themes`. Expected: PASS, no new warnings.
- [ ] **Step 7: Commit** `git commit -m "feat(storefront): orders always belong to a signed-in shopper"`

### Task 6: Remove the storefront's Supabase shopper auth and update the docs

**Files:**
- Delete: `packages/db/src/customer-client.ts`, `packages/db/src/customer-server.ts` and their `exports` in
  `packages/db/package.json`, if a repo-wide grep finds no importer besides each other (the mobile repos call the API,
  so they don't count). Keep `customer-token.ts` (Reach, phase 2); fix the comment in it and in `server.ts` that
  names `customer-server`.
- Modify: `AGENTS.md` (the `packages/db` row and the `supabase.auth.getUser()` rule: storefront shoppers are WorkOS
  shopper sessions now; Reach still uses `customer-token`), `docs/api.md`, `docs/architecture.md`, `docs/CLEANUP.md`
  (add phase 2: Reach moves to shopper WorkOS, then switch off Supabase shopper auth), `apps/storefront/ENV.md`
  (drop Supabase-auth-only notes if any).

- [ ] **Step 1: Grep** `rg -n "customer-client|customer-server|createCustomer(Server)?Client" apps packages scripts docs`.
  Expected: only the files above.
- [ ] **Step 2: Delete and edit as listed.**
- [ ] **Step 3: Run the full CI set** `npx turbo run typecheck lint test --concurrency=1` (low-RAM machine, no dev
  server up). Expected: all green, 0 lint errors, no new warnings.
- [ ] **Step 4: Build**, since routing and auth changed: `NODE_ENV=production npx turbo run build --concurrency=1`.
  Expected: success; checkout, account and order pages still listed as ISR/static, not dynamic.
- [ ] **Step 5: Commit** `git commit -m "chore(storefront): drop Supabase shopper auth from the storefront"`

### Task 7: Manual run and test log

**Files:**
- Create: `docs/test-runs/2026-12-18-shopper-accounts.md`

- [ ] **Step 1: Local run with `/run-mcloud` on `spiritb`** (never `locd26`), `SHOPPER_WORKOS_*` from `.env.local`,
  `localhost:3001` registered as a redirect URI in the shopper WorkOS environment:
  1. Add to cart, open checkout signed out: sign-in panel shows, order summary stays.
  2. Email code: enter email, type the code, the form shows "Signed in as …"; place an M-Pesa order; the order page
     shows the full view (`owner: true`).
  3. Sign out from the account page; the order page now shows the basic view.
  4. Google on the platform host: returns to the same checkout URL, cart intact, signed in.
  5. Account page: an existing shopper's past orders and wishlist show after signing in.
- [ ] **Step 2: Staging** (after the user has set its env): Google returns to staging's platform host; a return on a
  custom domain lands on `/store/<slug>/…` on staging, with no ticket.
- [ ] **Step 3: Production handoff**, only with the user, after merge and deploy, on a test domain attached to
  `spiritb` (never a client's domain): Google from the custom domain's checkout comes back signed in on that domain;
  reloading the ticket URL fails and lands on `/`.
- [ ] **Step 4: Write the log** (what was run, results, screenshots kept out of git per the media rule) and commit
  `git commit -m "docs: shopper accounts test run"`.
