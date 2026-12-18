# Checkout sign-in and cart delivery Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Quieter checkout sign-in with an inline terms tick, the Reach icon, and the delivery location chosen on the cart.

**Architecture:** `ShopperSignIn` gets a `variant` ('page' | 'checkout'), plus a required tick under the form. After sign-in it calls `acceptTerms()` itself when the tick was given; Google carries the tick in sessionStorage. Zone choice is pure rules in `lib/delivery-zones-logic.ts` (import-free, usable by themes), stored per store in localStorage by a small storefront hook, and passed into the cart and checkout themes as props.

**Tech Stack:** Next 16, React 19, Tailwind 4 `--sf-*` tokens, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-18-checkout-sign-in-and-cart-delivery-design.md`

## Global Constraints

- Checkout heading, verbatim: "You'll need to sign in to check out".
- Tick text (unchanged wording): "I accept Spiritbulb's terms of service and allow Reach to create and manage my account for this store and other stores in the marketplace." with the link to `https://www.spiritb.uk/terms`.
- Checkout delivery line: "Delivery to <location> · <rate> · Change".
- `--sf-*` colours only; `no-fixed-colours.test.ts` covers CartPage/CheckoutPage/ShopperSignIn.
- localStorage key per store: `sf-delivery-zone:<slug>`; sessionStorage flag `mc-reach-terms-ticked`.

## Review Focus

- A stored zone that has since been switched off or deleted must not be used: it falls back to the picker (`chosenZoneId` test).
- One available zone is preselected on the cart, so the Proceed button is never stuck (`chosenZoneId` test).
- Google with the tick: the return lands signed in with no extra step (flag read once, then cleared). Checked by hand.
- Email code without JS-state loss: the tick given before "Email me a code" still counts after the code step. Checked by hand.
- A store with no zones: the cart shows "Free" shipping and Proceed is enabled (`cartShippingLabel` test).

---

### Task 1: Zone choice rules and storage

**Files:** Modify `apps/storefront/lib/delivery-zones-logic.ts` (+ `.test.ts`); create `apps/storefront/hooks/useDeliveryChoice.ts`, `apps/storefront/hooks/useDeliveryZones.ts`.

**Interfaces — Produces:** `zoneStorageKey(slug: string): string`; `chosenZoneId(zones: readonly ZoneLike[], storedId: string | null): string | null` (stored id when it names an available zone, else `initialZoneId`); `cartShippingLabel(hasDeliveryZones: boolean | undefined, rateLabel?: string | null): string` (rate label when given, 'Choose a location' when zones exist, else 'Free'). `useDeliveryZones(slug): DeliveryZone[]` (moves the checkout fetch); `useDeliveryChoice(slug, zones): { zoneId: string | null; setZoneId(id: string): void; ready: boolean }`.

- [ ] Failing tests: stored available id kept; stored unavailable or unknown id → `initialZoneId`; single available zone preselected; key is `sf-delivery-zone:spiritb`; label cases above.
- [ ] Run, see FAIL. Implement. Run, PASS. Commit `feat(storefront): remember the delivery location per store`.

### Task 2: Delivery on the cart, summary at checkout

**Files:** Modify `packages/themes/src/types.ts` (cart: `deliveryZones?`, `deliveryZoneId?`, `onSelectZone?`; checkout: `chosenZoneId?: string | null`), `packages/themes/src/classic/CartPage.tsx`, `packages/themes/src/classic/CheckoutPage.tsx`, `apps/storefront/app/(storefront)/store/[slug]/cart/page.tsx`, `.../checkout/page.tsx`.

- [ ] Cart: location pills (same `sf-pill` style as checkout) in the Order Summary, shipping row and total include the chosen rate, Proceed disabled with "Choose a delivery location" when zones exist and none chosen.
- [ ] Checkout: initial zone = `chosenZoneId` prop when valid; when set, show the one-line summary with a Change link to the cart, else the existing picker.
- [ ] Run storefront tests + typecheck. Commit `feat(storefront): choose the delivery location on the cart`.

### Task 3: Inline terms tick, checkout variant and the Reach icon

**Files:** Modify `apps/storefront/components/reach-logo.tsx` (add `ReachIcon`, currentColor letter), `apps/storefront/components/store/ShopperSignIn.tsx`, `.../checkout/page.tsx` (`variant="checkout"`), `.../account/dashboard/page.tsx` (icon); create `apps/storefront/lib/shopper-terms-tick-logic.ts` (+ test).

**Interfaces — Produces:** `shouldAutoAccept(s: { pendingTerms: boolean; ticked: boolean }): boolean`; `TERMS_TICK_KEY = 'mc-reach-terms-ticked'`.

- [ ] Failing test for `shouldAutoAccept` (true only when both), run FAIL, implement, PASS.
- [ ] Panel: tick under the form, required for Google (anchor blocked until ticked, sets the session flag) and email; effect auto-accepts when `pendingTerms` and ticked (state or flag), clearing the flag; compact fallback (tick + Continue + sign out) when pending and not ticked; checkout variant heading; page variant uses `ReachIcon`.
- [ ] Run storefront tests, lint on touched files, typecheck. Commit `feat(storefront): accept Reach terms with a tick under the sign-in form`.

### Task 4: Verify

- [ ] With `/run-mcloud` on spiritb: before/after shots of cart, checkout (with items in the cart) and sign-in; tick blocks the buttons; the fallback for a pending session accepts in one click.
- [ ] Stop the dev server; `npx turbo run typecheck lint test --concurrency=1`; `NODE_ENV=production npx turbo run build --concurrency=1`.
- [ ] Update `docs/architecture.md` (consent now inline) and the test-run note; commit `docs: inline terms tick and cart delivery`.
