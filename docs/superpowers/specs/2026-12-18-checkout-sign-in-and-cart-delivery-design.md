# Checkout sign-in, inline terms tick, and delivery on the cart

Date: 2026-12-18. Status: approved. Follows `2026-12-18-shopper-account-pages-design.md` and changes
its consent step.

## Intent

Testing the Reach sign-in at checkout showed three problems. The Reach wordmark pulls attention
away from the store. A separate consent step after signing in adds a screen that would grow
infuriating. And shoppers pick a delivery location (and see the real total) only after they have
already been asked to sign in.

## Decisions (the user's)

- At checkout the sign-in panel has no Reach heading: "You'll need to sign in to check out", then
  Google and email. The sign-in page keeps the Reach heading, with the Reach **icon**, not the
  wordmark. The account page uses the icon too.
- The terms checkbox is one small line under the form, on the sign-in page and at checkout. It
  must be ticked before "Continue with Google" or "Email me a code" works. Acceptance is recorded
  automatically when sign-in completes (for Google, a tick remembered in the browser across the
  round trip). No separate step.
- A shopper already signed in who never accepted (only possible for sessions from before this
  change) sees a compact fallback: the checkbox and Continue, once.
- Delivery locations move to the cart. The chosen location's rate is in the cart total. With
  several locations, "Proceed to checkout" waits for a choice; one location is preselected. The
  choice is remembered per store in the browser. Checkout shows "Delivery to <place> · <rate> ·
  Change" (Change returns to the cart). With no valid choice (old tab, direct link), checkout
  falls back to the full list. The server still validates the zone and reads its rate.

## Approaches

- Inline tick, recorded on sign-in (chosen) vs. the separate step from the previous design
  (rejected by the user as infuriating). Sign-in is rare (the session lasts weeks) and an
  accepted identity is never asked again, so the tick is not repeated every checkout.
- Zone on the cart, remembered in localStorage (chosen), like the cart itself. A server-side choice
  would need a session, and the cart page is before sign-in.

## Constraints

Same as before: `--sf-*` tokens only, store pages stay cached, the server never trusts a
client price. `packages/themes` reaches the storefront by relative path, so shared zone rules stay
import-free in `lib/delivery-zones-logic.ts`.
