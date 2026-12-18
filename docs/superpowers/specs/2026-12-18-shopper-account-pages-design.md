# Shopper account pages: visual pass, Reach branding and terms consent

Date: 2026-12-18. Status: approved. Ships to prod with the shopper-accounts work now on staging.
The M-Pesa number fix (`2026-12-18-shopper-mpesa-number-design.md`) follows this.

## Intent

The sign-in page and the account page look rough next to the store around them. Shoppers should
see one **Reach account** behind every store, not a separate login per shop. And the platform
needs each shopper's recorded consent to Spiritbulb's terms, and to Reach creating and managing
the account across the marketplace.

## Goals

- Sign-in page and account page (orders, wishlist, details) look consistent with each store's
  theme (`--sf-*` tokens only, no fixed colours).
- Reach branding on the sign-in panel: the Reach mark, "Sign in with your Reach account", the
  store's name underneath, then Google and the emailed code as today.
- A one-time consent step after a shopper's first sign-in. It says "Welcome to Reach. Your
  account works in every Reach store", then shows a required checkbox: "I accept Spiritbulb's
  [terms of service](https://www.spiritb.uk/terms) and allow Reach to create and manage my account
  for this store and other stores in the marketplace." and a Continue button.
- Acceptance is saved once per Reach identity and counts in every store. Existing shoppers
  accept once on their next sign-in.

## Non-goals and anti-goals

- No change to how sign-in works (Google, emailed code) or to sessions and cookies.
- A returning shopper who has accepted must never see the step again. Adding a click to every
  checkout counts as failure.
- Do not hide the step only in the browser. Until a shopper accepts, the server treats them as
  not signed in for every customer action.
- Public store pages stay cached (no cookie reads under `store/[slug]`).

## Approaches

- **A. Once, after the code (chosen).** Same sign-in for everyone. One extra screen only when this
  identity has never accepted. Needs a saved record.
- B. A checkbox under the email field on every sign-in. No storage, but every returning shopper
  ticks it at every checkout. Rejected.
- Telling new from returning shoppers before the code is entered would reveal which emails have
  accounts, so the step can only come after the code.

## Design

- **Record:** a new table (in a `migrations/` file), keyed by the shopper's WorkOS user id, with
  email, terms version, the store where they accepted, and when. The terms version is a constant
  in code, so a later change to the terms can ask again. Service-role only; no browser access.
- **Server enforcement:** `getStoreCustomer()` returns null when the session's identity has not
  accepted the current version. Every customer route (checkout, account, wishlist, reviews, order
  detail) then refuses or shows the signed-out view, with no edits to those routes.
- **Me route:** also reports whether this identity still needs to accept. A new session-gated
  POST route records acceptance. It accepts only `accepted: true`, takes identity from the
  session, and is idempotent.
- **Browser:** `CustomerAuthContext` exposes `user` only after acceptance. Before that it exposes
  `pendingTerms: { email }`, so the nav, wishlist and checkout keep treating the shopper as signed
  out. `ShopperSignIn` shows the consent step whenever `pendingTerms` is set: after an emailed
  code, after returning from Google, and for a shopper who was already signed in on staging. The
  step offers "Not you? Sign out".
- **Visual pass:** after surveying good account and sign-in pages on the web:
  - sign-in page: Reach-branded card on the store's own background;
  - account page: header with greeting and sign out, then Orders, Wishlist and Details tabs;
  - orders as cards (number, date, status badge, total, items), linking to the order page;
  - wishlist as a product grid;
  - details as a tidy form.
  All colours come from `--sf-*` tokens.

## Left to the builder

Exact layout and copy beyond the lines above, the table and route names, the route kind of the
accept route (per `docs/api.md`), and the tests: pure logic in `*-logic.ts` with sibling tests,
`public-cache` and `no-fixed-colours` stay green. Before and after screenshots of spiritb with
`/run-mcloud` go to the user and are not committed.
