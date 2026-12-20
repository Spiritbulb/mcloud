# Guest checkout lands on the order page (2026-12-17)

**Bug:** after a manual M-Pesa checkout, emptying the cart tripped the checkout page's
"empty cart → go home" effect, which raced the push to the order page and usually won.
Guests ended up on the store homepage with no sign their order went through.

**Fix:** `leavingRef` in `checkout/page.tsx` skips the empty-cart redirect once an order is on
its way to the order page. The STK path now also empties the cart (`onDarajaPaid`), as the
order page opens.

**How:** storefront dev server on :3001, headless Chromium as a guest on `spiritb` (manual
till, no Daraja): add Tic-tac (KES 1), checkout, phone 0712345678, code `TESTFIX1712`,
submit, record main-frame navigations for 12 s.

| Run | Navigations after submit | Result |
|---|---|---|
| With the fix | `/store/spiritb/orders/ORD-…` | Pass: order page, "Awaiting payment confirmation", item and total, sign-in prompt for details |
| Fix stashed | `/store/spiritb` | Reproduces the bug: homepage |

**Not covered:** the STK (Daraja) path; spiritb has no Daraja configured. Typecheck, lint and
test pass.

**Left behind:** three pending KES 1 test orders on spiritb with code `TESTFIX1712`.
