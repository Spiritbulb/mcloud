# Shopper account pages and Reach terms step: local run

Date: 2026-12-18. Storefront `next dev` on :3001, store `spiritb`, live database (migration
`20261218c_shopper_terms_acceptances.sql` applied). The shopper session was a local store-scoped
token signed with the dev cookie password, with a made-up WorkOS user id. No emailed code was used.

| Check | Result |
| --- | --- |
| `/auth/me` before accepting | `{ email, needsTerms: true }` |
| `/api/store/spiritb/account` before accepting | `customer: null` (server treats the shopper as signed out) |
| `POST /auth/terms` with `accepted: false` | 400 |
| `POST /auth/terms` as a form post | 415 |
| Account page before accepting | redirects to sign-in, which shows "Welcome to Reach" |
| Continue before ticking the box | disabled |
| Tick, then Continue | lands on the account page |
| Accept a second time | 204 (idempotent) |
| Sign-in page again | skips the step, goes to the account page |
| "Not you? Sign out" on the step | session cleared, email step shown |

Screenshots (kept locally, not committed) showed:
- the sign-in page as a card with the Reach wordmark, "Sign in with your Reach account", "to continue to Weird
  Candy", Google and email;
- the account page with greeting, Reach account line, Orders / Wishlist / Details tabs, an order card
  (thumbnail, title, date, item count, "Paid · being prepared" chip, total, "Order details"), the empty-wishlist
  state, and the Details tab as two cards.

Not covered here: Google sign-in and a real emailed code. Test those on staging after deploy.
