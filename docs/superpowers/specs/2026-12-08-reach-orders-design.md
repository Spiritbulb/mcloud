# Orders on the Reach kit: design

Date: 2026-12-08. Follows `2026-12-07-reach-dashboard-design.md` (approach 3: pages move to the Reach kit when
next worked on). This is the first page after Home and Look.

## Why

A seller opens Orders to do two things: **mark an order paid** and **mark it delivered**. Today both hide behind
two raw dropdowns inside an expanded table row ("Payment status", "Fulfilment status"), and the list shows little
that can be scanned: a number, an item count, a date and two status pills. The page should show each order's state
at a glance and put the one sensible next step on the row itself.

Many visits come from a phone: every row of the Reach app's web-orders screen (`~/reach/src/app/deliver/web-orders.tsx`)
opens this page in the browser.

## Goals

- Every order in the list shows what was bought, who bought it, the total and where it stands, without opening it.
- The next step is one button on the row: **Mark paid** or **Mark delivered**. Every change offers **Undo**.
- What needs doing is separate from what's done, and nothing that needs doing can fall off the list.
- Reads well on a phone.

## Non-goals

- Reach marketplace orders. Sellers handle those in the Reach app (parent spec, Non-goals).
- New payment rules. Setting an order paid by hand is already allowed (`setOrderStatus`, gated by
  `requireManagedStore`, values from `PAYMENT_STATUSES`) for cash and Till payments outside checkout.
- Search, date ranges, export, bulk actions.
- A separate order page (`/orders/[number]`). Orders open in place, as today.

## Anti-goals

- A paid, undelivered order disappearing from To do because newer orders pushed it out (today's 100-row cap).
- Any old `?filter=` link landing on the wrong list or on nothing.
- A mis-tap that can't be taken back.

## Approaches

1. **Group the 100 newest orders in the browser.** Smallest change; keeps one query. A busy store loses old
   undelivered orders from To do silently. Rejected for that reason (anti-goal 1).
2. **To do from its own query (chosen by the user).** A new server action returns every order that still needs a
   step, uncapped (the list stays short by nature: orders leave it as they are handled). Done and All page
   newest-first with "Show more". Costs one server action.

Undo: **save at once, Undo saves the previous value back** (our call). Delaying the save until the toast closes
loses the change if the tab closes.

## Decided

### States and the next step (pure logic, `order-logic.ts`)

Each order has one **stage**, from `status`, `fulfillment_status`, `created_at` and `now`:

| Stage | When | Row label | Button |
|---|---|---|---|
| `awaiting-payment` | `status = pending`, under 7 days old | Waiting for payment | **Mark paid** |
| `to-deliver` | `status = paid`, `fulfillment_status ≠ fulfilled` | Paid · Not delivered (Partly delivered if `partially_fulfilled`) | **Mark delivered** |
| `delivered` | `status = paid`, `fulfillment_status = fulfilled` | Delivered | none |
| `not-paid` | `status = pending`, 7 days old or more | Not paid | none |
| `refunded` / `cancelled` | that `status` | Refunded / Cancelled | none |

A legacy `status` outside these (e.g. `fulfilled`) gets its label from `statusLabel` and no button.

- `UNPAID_AFTER_DAYS = 7`, exported; the page's note uses the same constant.
- Mark paid sets `status = paid`. Mark delivered sets `fulfillment_status = fulfilled`.
- Waiting-for-payment rows carry the shared rules' notes: `isToConfirm` → "Customer may have paid. Check your
  M-Pesa messages."; `isUnderpaid` → "Customer paid KES 500 of 850" from `metadata.mpesa_amount_paid` (select it
  as `amount_paid:metadata->>mpesa_amount_paid`); otherwise none. That amount is always KES (M-Pesa), so for an
  order in another currency the note is "Customer paid less than the total", without figures (our call).
- "Delivered" replaces "Fulfilled" everywhere on this page. Database values do not change.

### Lists

A `SegmentedControl` with **To do** (default), **Done**, **All**.

- **To do:** two `Section`s, "Waiting for payment" then "To deliver", each oldest first (the longest-waiting at
  the top). An empty section is hidden. Both empty: "Nothing to do. New orders show up here." with a link to All.
- **Done:** delivered, not paid, refunded, cancelled; newest first, paged.
- **All:** every order, newest first, paged.
- A note under the control on To do and Done: "Orders not paid within 7 days move to Done as Not paid."

Above the control, a `Sentence` in place of the stat strip: "3 to deliver and 2 waiting for payment." When To do
is empty: "Nothing waiting right now." No zeros (parent spec). (A "delivered this month" count was dropped, our
call: orders have no delivery date, and one would need a migration.)

### Old `?filter=` links

Linked from Home (`to-fulfil`), Analytics (`pending`) and the web org overview (`to-fulfil`, `to-confirm`,
`underpaid`). `parseOrderFilter` keeps accepting every value in `ORDER_FILTERS`.

- `to-fulfil` → To do, scrolled to "To deliver".
- `pending` → To do, scrolled to "Waiting for payment".
- `to-confirm`, `underpaid`, `paid`, `fulfilled`, `cancelled` → a single `Section` of just those orders (the same
  rules as today's `filterOrders`), titled with the filter, with "Show all orders" back to To do.
- anything else → To do.

### Opening one order from a link (`?order=`)

The Reach app's web-orders screen opens Orders for every row without saying which (decided by the user: it should
open the tapped order).

- Orders accepts `?order=<order_number>` (URL-encoded). The page asks the server for that order by number,
  scoped to the store (AGENTS.md: client order ids are the order *number*, looked up scoped to the store),
  shows the list its stage belongs to (To do or Done), scrolls to it and opens it in place.
- If it is not on the loaded page of Done, it is shown at the top of Done anyway (from the lookup), opened.
- Not found in this store: the page shows To do with a notice "Order #1042 wasn't found in this store."
- `?order=` wins over `?filter=` when both are present.
- Server: new `getOrder(storeId, orderNumber)` in `order-actions.ts`: `requireManagedStore`, then the order with
  that `order_number` and `store_id`, same columns as the lists, plus its item rows.
- **Reach app** (`~/reach`, separate repo and release): `src/app/deliver/web-orders.tsx` opens
  `${settingsPath}/orders?order=${encodeURIComponent(item.order_number)}` instead of `${settingsPath}/orders`.
  Ship the web side first: only the page reads the parameter, so app builds without the change keep landing on
  To do, which still works, and the app change can follow in its next update.

### Row

Built on the kit `Row`, with a new optional **`action`** slot (a node shown right of the value; the row's own click
still opens the order). Contents:

- Leading: today's overlapping product thumbnails (`ProductStack`), instead of the Row's icon circle.
- Title: `#1042 · 0712 345 678`: the customer's phone, else email, else just the number. No name (our call):
  storefront checkout doesn't collect one (guest `customers` rows are "Guest", and only Reach checkout writes
  `shipping_address`, without a name).
- Subtitle: `2 items · <stage label> · <date>`, then the note line if any.
- Value: the total, `formatMoney`.
- Action: the button, or nothing.
- Phone (below `md`): the button goes full width under the text.

A click on the button does not open the row.

### Opening an order

In place, under its row, as today: contact (email, phone), items with thumbnails, customer note, totals. The
dropdowns go. In their place, plain buttons for the rare changes, showing only those that change something:
**Mark delivered / Mark partly delivered / Not delivered yet** (fulfilment), **Mark paid / Back to waiting for
payment / Refunded / Cancelled** (payment). Each goes through the same Undo toast.

### Changing an order, with Undo

1. The row updates at once (optimistic) and moves to its new list.
2. `setOrderStatus` saves it. On failure the row reverts and the toast says "Couldn't update #1042. Try again."
3. Toast, about 6 seconds: "#1042 marked delivered. **Undo**". Undo calls `setOrderStatus` with the previous value
   and moves the row back.

One change per order at a time: the row's buttons are disabled while its save is in flight.

Toast: the kit's existing Sonner `Toaster` (`packages/ui/src/sonner.tsx`), mounted once in the merchant root
layout. `sonner` is already a dependency of both `@mcloud/ui` and the storefront.

### Server (`apps/storefront/lib/admin/order-actions.ts`)

- New `listTodoOrders(storeId)`: `requireManagedStore`, then orders of that store where (`status = paid` and
  `fulfillment_status ≠ fulfilled`) or (`status = pending` and `created_at ≥ now − 7 days`), no row cap, plus
  their item rows in one batched query (as `listOrders` does).
- `listOrders(storeId, { view, before? })`: `view` is `done`, `all`, or one of the single-list filters (`paid`,
  `fulfilled`, `cancelled`); filtered **on the server** so every page of 100 is full (our call). Newest first,
  `created_at` cursor for "Show more", returns `hasMore`. The filter for each view comes from a pure function in
  `order-logic.ts` (`orderViewQuery(view, now)`), tested against the same cases as the stage logic so the SQL
  and TypeScript readings of a stage cannot drift. `to-confirm` and `underpaid` come from `listTodoOrders` (always
  pending and under 7 days old), filtered in the browser.
- Both select the new `amount_paid` column.
- `setOrderStatus` unchanged.

## Constraints

- AGENTS.md: no database reads from the browser; every query scoped by `store_id` after `requireManagedStore`;
  settings pages don't gate themselves (layout does); pure logic in `*-logic.ts` with sibling tests; the kit
  imports nothing from apps; sizes in rem (the dashboard root is 110% from 768px up).
- Keep `isToFulfil` / `isToConfirm` / `isUnderpaid` from `@mcloud/merchant/order-rules` as the source of truth;
  the stage logic builds on them rather than restating them.
- Home's "Deliver N orders" count (`isToFulfil`) and Orders' "To deliver" must agree.

## Left to the builder

- Exact spacing, button size and the phone layout details, within the kit's look.
- The skeleton and error states (use `LoadError` and the kit skeletons, as today).
- Whether the scroll-to for `to-fulfil` / `pending` uses an anchor or `scrollIntoView`.
