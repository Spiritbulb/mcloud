# Shopper accounts: sign-in at checkout (2026-12-18)

**Change:** checkout needs a signed-in shopper. Shoppers sign in on a separate WorkOS environment
(`@mcloud/auth/shopper`) with Google or an emailed 6-digit code; guest checkout is gone. Spec
`docs/superpowers/specs/2026-12-17-shopper-accounts-design.md`, plan
`docs/superpowers/plans/2026-12-18-shopper-accounts.md`.

**How:** staging (Dokploy), after both migrations were applied
(`20261218_customers_lower_email_unique.sql`, `20261218b_shopper_handoff_tickets.sql`), by hand
in a browser.

| Step | Result |
|---|---|
| Open checkout signed out, choose Google | Pass: went to Google |
| Return from Google | Pass: back on the store's checkout, signed in, cart kept |
| Complete the checkout | Pass: landed on the order page |

**Not covered yet:**
- Email-code sign-in at checkout.
- Sign out, then the order page's basic view.
- An existing shopper's past orders and wishlist after signing in again.
- The custom-domain handoff: staging never hands off by design. It needs production and a test
  domain attached to `spiritb`, never a client's domain.

**Follow-up:** the shopper account page works but needs a visual pass.

Automated: typecheck, lint (0 errors) and tests pass; the production build succeeds with store
pages still ISR.
