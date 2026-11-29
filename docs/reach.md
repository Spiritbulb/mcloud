# Reach marketplace

Reach is the mobile marketplace (the `reach` Expo app, in its own repo). Its backend is `apps/web`
(`/api/mobile/reach/*`, `lib/reach`) and its vendor controls are in the **store dashboard**
(`apps/storefront`, Settings → Reach marketplace). A Reach vendor *is* an mcloud store.

## How a store becomes a vendor

1. **List.** The owner/admin turns on "List my store" (`lib/admin/reach-actions.ts`
   `setReachListed`). That creates the store's `reach_vendors` row (`store_id`, unique) and sets
   `listed`. Only commerce stores that are active can list (`canListOnReach`).
2. **Marketplace.** `GET /reach/products` returns every active product of every listed store
   (plus the legacy products below), with `vendorName`, `storeSlug`, `storeUrl`. Unlisting hides the
   products; keys keep working so orders already placed can be finished.
3. **Keys.** The dashboard issues store keys (`RCH-XXXX-XXXX-XXXX`, `generateStoreKey` in
   `@mcloud/merchant/reach`, max 10 active). A person enters one in the app
   (`POST /reach/confirm-vendor` → `reach_confirm_vendor`), which records them in
   `reach_vendor_members`. One vendor per user.
4. **Revoke.** `vendorFor()` (`apps/web/lib/reach/vendor.ts`) requires the member's key *and* the
   vendor to be active, so revoking a key ends that person's access on their next request. The app
   calls `GET /reach/vendor/me` on the dashboard and returns to the key screen on 403.

## Areas and approval

- **Areas** (`reach_areas`): a two-level list (town > area) the Reach admin maintains from the app. A store has
  a home area plus optional delivery areas (`reach_vendor_areas`). Coverage is hierarchical
  (`@mcloud/merchant/reach-areas`): serving a town covers its areas, and a buyer who picked a town sees every
  store in it. Siblings do not serve each other. Buyers choose their area in the app; the app can suggest the
  nearest one from GPS (`nearestArea`). `GET /reach/products?area=` and order creation both enforce it.
- **Approval** (`reach_vendors.approval_status`, rules in `@mcloud/merchant/reach-approval`): owner requests
  from the dashboard (needs a home area) -> `pending` -> admin `approve` / `reject` (reason required) ->
  `approved`; `suspend` / `reinstate` later. Buyers only see `isSellable` vendors (active, listed, approved,
  placed). Unapproved stores can still create keys and prepare stock. Moving an approved store's home area
  sends it back to `pending`. Stores that were listed before approvals existed were grandfathered as approved;
  hand-made (legacy) vendors with no area sell everywhere until placed.
- **Delivery details**: an order must carry the buyer's area and an address (`orders.shipping_address`); vendors
  see where to deliver and the buyer's phone only for orders containing their items.

## Reach admin (in the app)

Platform admins (`users.role = 'admin'`, reported as `isAdmin` by `/api/mobile/me`) get admin screens backed by
`/api/mobile/reach/admin/*`, all behind `requireReachAdmin` (`lib/reach/admin.ts`): review and decide listing
requests, manage areas, and see money. Pushes go to admins on a new request, to a store on a decision, a payout
or a paid order (`lib/reach/notify.ts`, over `device_push_tokens` / `sendPushToUsers` from `@mcloud/merchant/send-push`).

Pushes: `device_push_tokens` holds tokens from both the merchant app and Reach, which are separate Expo projects;
`sendPushToUsers` splits a mixed batch per project (Expo rejects mixed requests) and logs every failed ticket as
`[push] not delivered`. The app registers its token on the vendor dashboard and the admin home. Tapping a push opens
the screen for its `data.type` (`order`, `listing`, `payout`, `review`), or `data.path` if one is set (an in-app route).
Android channels: `default` (orders, payouts, decisions) and `promotions` (feature news and offers, which users can
mute alone). Marketing goes only through `sendPushToUsers(ids, { channelId: 'promotions', app: 'reach' })`, which
skips users who turned off News and offers and tokens from other apps; never send it straight to Expo, which bypasses
that opt-out. The only way to send an offer is the admin page **Reach promotions** (`/admin/reach-promotions`, `apps/web/app/admin/reach-promotions/`): title (65) and message (240), a recipient count, "Send test to me", and a confirmed "Send to everyone" that is audited as `reach.promotion.send` and refuses identical text within 10 minutes. It has no "open screen" option: promotions go to every role and no `data.type`/`data.path` target suits all of them. The app creates both channels at launch, and a push for a channel the phone doesn't have is dropped. Android delivery needs the Reach project's FCM V1 service-account key uploaded to
EAS (`eas credentials`); without it every ticket fails with `InvalidCredentials`.

## Profile and push labels

The Account tab's profile is Reach-only and lives in `reach_profiles` (keyed on the user id; a separate table because
`reach_users.role` is NOT NULL and drives role resolution). `GET/PATCH /api/mobile/reach/me/profile` read and upsert
`name` (1-60 chars, empty clears), `avatarUrl` (must sit under this project's public `avatars` bucket, derived
server-side from `NEXT_PUBLIC_SUPABASE_URL`) and `marketingOptOut` (the "News and offers" switch, stored as
`marketing_push_opt_out`). Name and photo fall back to the WorkOS values when unset. `POST /api/mobile/reach/me/avatar`
(multipart `file`, JPEG/PNG/WebP, 5 MB) stores `avatars/reach/<userId>/avatar-<ts>.<ext>` and saves the URL. Rules are in
`lib/reach/profile-logic.ts`. `POST /api/mobile/push-token` takes an optional `app` (`'reach'`, else null) saved on
`device_push_tokens.app`.

## Money


Unchanged: `docs/payments.md` rules apply. Every Reach order is created in the marketplace store
(`REACH_STORE_ID`, `lib/reach/store-config.ts`), priced with its markup and fee, paid through
PalPluss into `reach_payments`, with one `reach_vendor_payouts` row per vendor (their base prices),
`held` until the vendor marks their part delivered. Products from different stores can share an
order. The vendor sees only their own lines (`ownedProductIds`).

**Earnings** (`reach_finance_summary`): `gross` is what buyers paid for paid Reach orders, `vendor_share` what
those orders owe stores (their own prices), `reach_earned = gross - vendor_share` (markup and service fees).
Vendor share is `held` until the store marks the order delivered, then `owed` until you pay it, then
`paid_out`. Payouts are manual: send M-Pesa to the store's `payout_phone` (set on the dashboard), then record it
with `POST /admin/payouts` (`reach_mark_vendor_paid`): it settles every delivered order the store was owed for
under your M-Pesa reference, and cannot pay an order twice.

A store's own dashboard Orders tab does **not** show Reach orders (they belong to the marketplace
store). Vendors see them in the app.

## Legacy vendors

Vendors made by hand before this (`store_id` null, e.g. Munch Hub) keep working: their products live
in the marketplace store and are assigned in `reach_product_vendors`. `vendorForProduct`
(`lib/reach/catalog-logic.ts`) holds the one rule for who sells a product. To move one onto a real
store, set its `store_id` and move the products; nothing does that automatically.

## The mobile app (`reach` repo)

Expo SDK 57, expo-router, dark only. Screens use the kit in `src/ui` (tokens, `Button`, inset `Section`/`Row`,
`Field`, `Banner`, states) and native-stack large titles, so new screens should be built from it.

- **Buyer** (`/buy`): choose an area (curated list, or "use my location" -> nearest area), see approved stores
  that deliver there grouped by store, cart, then checkout with a delivery address and M-Pesa number.
- **Seller** (`/deliver`): join with a store key (type, paste, or scan the QR from the dashboard); the
  dashboard shows approval state, earnings (`/vendor/earnings`), orders with where to deliver, and product
  editing with camera photos (`/vendor/products/[id]/photo`, resized before upload).
- **Admin** (`/admin`, platform admins only): review and decide requests, place stores in areas, manage areas,
  see earnings and record manual payouts.

Native modules (changing these needs an EAS build; everything else ships over the air): `expo-location`,
`expo-camera`, `expo-notifications`, `expo-haptics`, `expo-image-manipulator`, `expo-clipboard`, `expo-blur`,
`expo-sqlite` (offline store), `expo-network`, plus the camera permission on `expo-image-picker` and the
notification icon. `google-services.json` (Firebase project `reach-10c78`) is in the app repo; it only lets the
phone receive pushes, sending needs the FCM key on EAS (above).

Offline: the app saves every GET response on the device (`src/lib/offline/`) and serves it while fresh (30 s for
orders, 2 min for most screens, 12 h for areas) or whenever mcloud can't be reached, so screen visits don't
always hit the API. Pull-to-refresh, any successful write, reconnecting and incoming pushes mark everything stale.
Writes need a connection, except "mark delivered", which is queued offline and sent on reconnect. Saved data is
cleared on every sign-in and sign-out. Seller sessions refresh through one shared in-flight request (WorkOS
refresh tokens are single-use), and only a 401 from `/api/mobile/auth/refresh` signs the user out; it answers
503 when WorkOS itself is unavailable.

## Sign-in through spiritb.uk

The Reach app signs in with a Spiritbulb account (email code or Google on spiritb.uk). The ticket is bound to a PKCE
challenge, so only the app that started the sign-in can redeem it. Routes: [api.md](api.md#reach-sign-in-through-spiritbuk-pkce-bound-handoff).

```
Reach app                       spiritb.uk                     mcloud.co.ke
---------                       ----------                     ------------
make verifier (random 32B)
challenge = base64url(sha256(verifier))
open auth session:
  https://spiritb.uk/go/reach?challenge=<c>
                                always a fresh sign-in, never this browser's session:
                                -> /login?app=reach&challenge=<c>
                                (email code or Google)
                                signed in -> POST /api/partner/auth/handoff
                                   { accessToken, refreshToken, codeChallenge: c, client: 'reach' }
                                   x-partner-secret             mint ticket, store challenge
                                                                <- { ticket }
                                302 reach://auth-callback?ticket=<id>
auth session returns the URL
POST /api/mobile/auth/handoff/redeem { ticket, verifier }       sha256(verifier) == stored challenge?
                                                                consume ticket (single use, 60s)
                                                                <- { accessToken, refreshToken }
saveSession(...)
```

A wrong verifier still consumes the ticket, so a stolen ticket cannot be retried. Older Reach builds keep using
`/api/mobile/auth/google/*` until it is removed (see CLEANUP.md).

## Rebrand

Not done yet, on purpose. Storefront URLs come from `storefrontUrl()` (`@mcloud/merchant/storefront-url`)
and the app's API origin is one constant in `src/lib/api.ts`, so the move off mcloud hosts is a
config change in those two places plus the storefront theme.

Migrations: `20261015_reach_store_link.sql` (applied), `20261016_reach_areas_approvals_finance.sql` (apply before
deploying the area/approval code), `20261015b_munch_hub_store.sql` (one-off; edit `v_area_slug` first).
