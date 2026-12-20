# Payments

Rails: **M-PESA** (Daraja STK push per merchant, or a manually entered M-PESA code),
**PayPal** (platform account, USD), **PalPluss** (platform wallet top-ups and Reach orders).

Daraja is only ever the merchant's: each store saves its own Daraja app's keys, and money goes to its own
till or paybill. The platform has no Daraja app or keys. Its own income (store plans, servers) is charged to
the org wallet, and the wallet is topped up only through PalPluss.

Shared decision logic is in [`packages/merchant/src/payments.ts`](../packages/merchant/src/payments.ts)
(with tests); the routes do the I/O.

## Checkout (all rails)

`POST /api/store/[slug]/checkout` creates the order. It **recomputes every price on the
server** from `products`/`product_variants` (client prices are ignored), adds the
delivery rate, stores `order_items`, and returns the `orderNumber` (`ORD-…`) and `total`.
It is idempotent per `idempotencyKey`. Everything after this keys on the **order number**,
scoped to the store.

### Retrying a checkout (SPI-10)

A double tap, a resend after a lost response, or Pay again after a timed-out poll must not make a
second order or a second prompt.

- **One key per attempt.** The checkout page keeps one idempotency key while the cart, contact
  details, payment method and delivery location stay the same (`lib/checkout-attempt.ts`), in memory
  only, so a later identical cart is a new order. The route returns the existing order for a known key.
- **Simultaneous requests.** A unique index on `orders (store_id, metadata->>'idempotency_key')`
  (`migrations/20261216_orders_idempotency_key_unique.sql`) refuses the second insert with `23505`;
  `createOrderWithPayment` and the Reach checkout then return the first order.
- **One prompt at a time.** `stk-push` refuses a prompt within a minute of the last one, or while
  another request is sending one (`stkPushWait`), and claims the order with a compare-and-set on
  `metadata.stk_claim` before calling Daraja or PalPluss. A failed send releases the claim.
- **Callbacks twice.** Already safe: `settleDarajaOrder` and `reach_settle_payment` only settle a
  pending order or payment, and only the call that settled it notifies anyone.
- **Reach app** (`POST /api/mobile/reach/shop/orders` and the old `/reach/orders`): see below.

## M-PESA Daraja (STK push)

1. Client → `POST /payments/mpesa/stk-push` with `{ storeSlug, phone, orderId: <orderNumber> }`.
   Any `amount` in the body is ignored.
2. Server loads the order **by store and order number**, requires it to be pending, the
   phone to equal the phone the order was placed with, and no prompt in the last 60 s.
   It charges `ceil(order.total)`, then stores `daraja_checkout_request_id` and
   `daraja_pushed_at` on the order.
3. Safaricom posts the result to `/api/payments/mpesa/callback` (the URL is hard-coded
   to the **web** app and registered with Safaricom; do not move it casually).
4. The callback matches the order by `CheckoutRequestID` and ignores orders already `paid`.
   Its body is only a **hint**: the callback is unsigned and the `CheckoutRequestID` is also
   returned to the buyer's browser, so a forged "success" is possible. The order is marked
   `paid` only when the paid amount covers the total **and** Safaricom's STK Query
   (`confirmDarajaPayment`, `packages/merchant/src/daraja.ts`) confirms the transaction with the
   store's own credentials. A short amount records `payment_status: 'underpaid'` for a human;
   an unconfirmed success leaves the order pending.
5. The buyer's browser polls `GET /payments/mpesa/status?orderId=<orderNumber>`. While the order is
   still pending, the poll runs the same STK Query (at most every 8 s per order, after the prompt is
   10 s old) and settles it, so a callback that never arrived, or arrived before Safaricom could
   confirm, cannot strand a paid order. Callback and poll share `settleDarajaOrder`, which only
   reports success to the call that flipped the order, so the merchant is notified once.

Only web has a callback route (the storefront's copy was removed; Safaricom is registered against
web, and an unsigned callback endpoint on a second origin was only extra attack surface). The STK
Query response carries no receipt number, so an order settled by the poll alone has no
`mpesa_transaction_code`.

The manual path (`/api/store/[slug]/checkout/mpesa-code`) attaches a code the buyer typed;
the merchant confirms it by hand. The order detail in the store's Orders screen shows the code, with
**Confirm payment** (marks it `paid`) and **Code is wrong** (moves the code to `mpesa_rejected_codes` and sets
`payment_status: 'code_rejected'`; the buyer's order page then offers to send it again, up to the 3 submissions
`mpesa-code-logic.ts` allows, and each new code notifies the store's managers). A shopper who left an email is
emailed that the code was not found, with a link to their order page (`codeRejectedEmail`, once per code). Every order
with a usable phone number has a **WhatsApp** link in its detail, with a message already written; after a rejection it
names the code and links the order page (`components/store/order-whatsapp-logic.ts`). Both act only on a still-pending
order (`confirmPayment` / `rejectCode` in `lib/admin/order-actions.ts`, rules in `lib/order-payment-logic.ts`).

A `paid` set by the merchant is their word, not a provider's: it is recorded as `paid_confirmed_by: 'merchant'`
with the user, the time and the code (`paid_confirmed_code`), and `payment_status: 'completed'`. The row's
**Mark paid** and the Payment switch record the same mark but keep `payment_status`, so their Undo leaves the order
payable. Only `payment_status: 'submitted'` means a code the shopper typed: an underpaid STK order also stores
Safaricom's receipt in `mpesa_transaction_code` and keeps its "paid KES X of Y" note. An admin cancel records
`cancelled_from`, and an order that was ever paid can never be deleted.

Every write that rewrites an order's metadata (confirm, reject, Mark paid, the shopper's code, admin cancel and
delete) is a compare-and-set: `withMetadataGuards` (`@mcloud/merchant/order-guards`) makes it land only if
`payment_status`, the code, the submission count and the amount's absence are still what was read, so a callback
or a resent code is never overwritten. Of several code submissions at once only one lands and notifies managers, and
a code the store already rejected is refused without using a submission. Admin delete refuses an order that any
other table points at, before removing anything. Marking an
unpaid order delivered asks "Did the customer pay on delivery?" (Mark paid too / Deliver only): pay on delivery
is allowed, so it is never blocked.

Platform admins can cancel any order not already cancelled or refunded (a reason is required; cancelling never
refunds) and delete only unpaid or cancelled orders with no payment trace at all, from the admin Orders page
(`apps/web/app/admin/orders/actions.ts`, rules in `lib/admin-order-logic.ts`). Both are audited.

### Where a store's M-PESA details come from

`GET /api/store/[slug]/integrations` (used by checkout and the Payments screen)
starts from the **org's** row in `org_integrations` and lets the store's own `store_integrations`
row override it. So a store that never saved its own M-PESA details shows its organization's
till or paybill at checkout. This is intentional (Spiritbulb's stores share one paybill), but:

- Nothing in the app edits `org_integrations`; rows are added in the database. Choosing which
  stores use them is SPI-70 (`store_integrations.inherited_from_org` exists but nothing sets it).
- Only the **manual** details travel this way. STK push, its confirmation and the credential
  test read `store_integrations` only, so org-level Daraja keys would show as on but never work.
- The Payments screen says when it is showing the org's details. The first save creates the
  store's own row, with the manual details always included so a Daraja-only save cannot drop them.

The Daraja credential test (`/api/store/[slug]/payments/mpesa/test-credentials`) asks Safaricom for a
token against the same environment as real payments (`DARAJA_ENV`), with typed keys or the saved ones.

Merchants set an order's payment status by hand only to `pending`, `paid`, `refunded` or `cancelled`
(`PAYMENT_STATUSES` in `components/store/order-logic.ts`, which `order-actions` validates against).
The list must stay inside `orders_status_check`; a test pins it.

## PalPluss for Pro stores (STK to the merchant's own till)

A Pro store that has M-PESA on with a **till, or a paybill with its account number**, and no working
Daraja keys of its own, charges shoppers through PalPluss instead of asking them to type a code. The money
goes straight to the merchant's till or paybill (PalPluss `channelId`); we never hold it. Off until
`PALPLUSS_STORE_PAYMENTS=1` is set on **both** web and the storefront.

- **Same endpoints, no theme changes.** The checkout calls `POST /payments/mpesa/stk-push` and polls
  `GET /payments/mpesa/status` on web as before. `stk-push` picks PalPluss when `palplussSpecForStore` says the
  store is eligible (switch on, Pro via `getStorePlan`, chargeable manual details, no working Daraja). Otherwise
  it falls through to Daraja, unchanged. The storefront's `integrations` GET (`withPlatformStk`) reports
  `darajaEnabled: true` to **shoppers** for an eligible store, so checkout shows the STK form. **Managers** keep
  their real `darajaEnabled` (the Payments screen shows the Daraja keys' real state) and get `platformStk: true`;
  checkout reads `darajaEnabled || platformStk`, so an owner testing their own store sees the
  same form as a shopper.
- **Channel.** `ensureChannel` finds the store's till or paybill among PalPluss channels (list, match on type,
  shortcode and account) and registers it on first use, never as the default. No table stores it; an in-memory
  cache only saves calls.
- **Matching and settling.** The order stores `palpluss_transaction_id` (never sent to the browser, which gets
  the order number back). `POST /api/webhooks/palpluss/store` and the status poll both call `settlePalplussOrder`:
  re-fetch the transaction from PalPluss, `palplussOutcome` decides (`paid` only from `SUCCESS` with an amount
  covering `ceil(total)`; a short amount records `payment_status: 'underpaid'`), and `settleDarajaOrder` flips
  the order once. The receipt number comes from the webhook body only after PalPluss confirmed the payment.
- **Cost and limits.** Each prompt takes a fee from our PalPluss **service wallet**; if it runs out, prompts
  fail with `402` and shoppers see "Could not start the M-PESA prompt". Keep the wallet funded. PalPluss allows
  60 requests a minute per API key and may suspend an account with a poor success ratio; set
  `PALPLUSS_STORE_API_KEY` so that cannot reach wallet top-ups. Payouts (B2C) are not used and need KYC.
- **Not verified live.** Unit tests cover the decisions (`palpluss-store.test.ts`). Do one KES 1 order on a Pro
  test store, with the switch on, before announcing it. Open question: confirm with PalPluss that a channel on a
  till we do not own is authorised to receive prompts for it (their BYOC `credential_id` is the other option).

## Currency

An order is recorded in its store's currency (`stores.currency`: KES or USD). Every rail converts with the one
rate, `KES_TO_USD` in `packages/merchant/src/payments.ts` (`toKes`): M-Pesa (Daraja and PalPluss) charges a USD
order its KES equivalent rounded up (`mpesaAmountDue(total, currency)`) and checks payments against the same
figure; PayPal charges a USD order as is and a KES order converted. The cart and checkout show the same numbers
(`apps/storefront/lib/currency.ts`). Any other currency can't be charged.

## PayPal

1. `POST /payments/paypal/create-order` with `{ orderId: <orderNumber> }`. The PayPal order
   is **priced from the stored order lines and shipping**, in USD (a KES order converted at
   `KES_TO_USD`). Client-sent `items`/`totalKES` are ignored.
2. PayPal redirects the buyer to `GET /payments/paypal/capture-order?token=…`. (It is a
   GET because PayPal's redirect is; capture only succeeds for an order the payer approved.)
3. The route reads the PayPal order, loads ours (an already-paid order goes straight to its page,
   so a refresh is harmless), captures, and marks it `paid` only if the captured USD amount equals
   what the order is priced at; otherwise `payment_status: 'underpaid'`. The buyer is sent back to
   the store (`apps/web/lib/paypal-return.ts`): the order page on success, the cart otherwise.

## Wallet top-ups and Reach (PalPluss)

`POST /api/webhooks/palpluss` (wallet) and `/api/webhooks/palpluss/reach` treat the body
as a hint about *which* transaction changed. Status and amount are re-fetched from
PalPluss (`getTransaction`) before any credit or settlement, and a resolved top-up is
never processed twice.

**Top-up fee.** PalPluss charges KSh 3 per top-up (`TOPUP_FEE_KES`, `apps/web/lib/wallet-math.ts`).
The person topping up pays it: the STK prompt asks for the amount plus KSh 3, `wallet_topups.amount_cents`
stores the amount without it, and the webhook credits `topupCreditCents(confirmed, requested)`. That
keeps as the fee only what was paid above the requested amount, up to KSh 3, so a top-up
started before the fee existed is credited in full and an underpayment credits what was paid.


### Reach checkout retries

`createReachOrder` (`apps/web/lib/reach/checkout.ts`, rules in `checkout-logic.ts`) takes an optional
`idempotencyKey` (8 to 100 of `A-Z a-z 0-9 _ . : -`). The app should make one per checkout attempt and
keep it until the order is paid, fails for good or the cart changes. A request with a known key gets
the same order back: nothing new while it is paid or its prompt is still pending (a pending payment
older than 15 s is checked with PalPluss first), and a new prompt **for the same order** after a
failed, cancelled or expired one. A key reused by another shopper or for a different cart is refused
with `409`. Builds that send no key are matched by a cart fingerprint (payer, phone, area, address,
lines) against the same shopper's unpaid orders from the last 15 minutes. Returning an existing order
does not count against the prompt rate limit.
## Invariants (do not break)

- An order becomes `paid` only from a provider-confirmed amount that covers its total.
- The amount charged always comes from the stored order, never the request.
- A provider callback never changes an order it did not initiate (match on a stored id).
- Settled orders are never re-processed.
- Webhook handlers acknowledge quickly and are safe to run twice.

## Known gaps

- The Daraja callback is unsigned (Safaricom does not sign it). The defence is confirming each
  success with STK Query before settling (step 4). A forged callback can still record a bogus
  receipt number if it arrives after a genuine payment and before the genuine callback.
  **Verify with a live STK payment**: the STK Query path has unit tests with a stubbed Daraja only.
- The payment routes live in web only. The storefront's unused copies were deleted on 2026-12-05;
  only its `mpesa/test-credentials` remains (CLEANUP §2.5).
- Orders were previously looked up by `id` while the client sent the order *number*, so
  the callback may never have matched in production. Verify a live STK payment end to end
  after deploying this change.
