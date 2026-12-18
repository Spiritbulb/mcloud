# Old phone-only orders and the saved M-Pesa number

Date: 2026-12-18. Status: approved; scheduled after the account-pages pass, as a fix.

## Intent

Before shopper accounts, most buyers checked out with a phone number and no email (44 of 66
storefront orders had none). Signing in with an email cannot find those orders. A shopper should
get their old orders back once they prove the number is theirs. After that, checkout should
reuse their M-Pesa number instead of asking again.

## Goals

- Link a signed-in shopper's old orders by phone number, once they have proved they own it.
- Prefill the M-Pesa number at checkout from the shopper's account ("Pay with 0712 ••• 678 · Change").

## Non-goals and anti-goals

- No SMS codes or phone sign-in.
- Typing a number must never reveal anyone's orders. Anyone who knows a phone number could
  otherwise see that person's orders and address.

## Approaches

- A. Trust the number a signed-in shopper types. History appears at once, but anyone who knows a
  number can read that person's orders. Rejected.
- **B. Trust a number they have paid with (chosen).** A paid STK prompt proves the payer holds the
  phone: the prompt goes to that phone and is approved there with the PIN. Stk-push only sends
  to the order's own `customer_phone`. History appears after the shopper's next M-Pesa prompt
  payment.

## Design

- When a signed-in shopper's order settles as paid through the STK prompt (Daraja, confirmed by
  STK Query), the order's `customer_phone` becomes their verified number. Put it into one format
  with `normalizeKenyanPhone`, store it on their `customers` row and mark it verified (new column,
  in a `migrations/` file). Manual M-Pesa codes, PalPluss and PayPal do not verify a number.
- Linking: in each store where the shopper has a verified number, orders whose normalised
  `customer_phone` matches join the shopper's row. This covers orders with no `customer_id` and
  orders on a row with no email (the old phone-matched guest rows). Orders on a row with a
  different email stay where they are. Stored phone formats vary (07…, 254…, +254…, 9 digits), so
  compare normalised numbers.
- The verified number counts for every store the shopper uses (one Reach account), so linking
  also runs when the account page loads in another store.
- Checkout prefills the M-Pesa field from the account. The shopper can change the number in
  their account details. A changed number is verified only after a prompt payment to it.

## Left to the builder

Where the link runs (at settlement, or on account load, or both), how to normalise the 9-digit
values, and the tests for the pure matching logic (`*-logic.ts`).
