# Admin cancel and manual M-Pesa confirm

Status: approved 16 Dec 2026.

## Why

Paid revenue and a store's to-do list should be trustworthy: nothing counts as paid unless someone checked it, and test
or spam orders can be removed without SQL. Today the platform admin can only list orders, store owners cannot see the
M-Pesa code a shopper typed, and an unpaid order can be marked delivered with no question asked (21 of 47 pending orders
were, at the CLEANUP count).

## Decisions

1. **Admin cancel and delete** on the web admin Orders page (`apps/web/app/admin/orders`).
   - **Cancel** on any order not already cancelled or refunded. It asks for a reason and sets `status = 'cancelled'`.
     A paid order shows a warning that cancelling does not refund anything.
   - **Delete** only on orders where no money was ever recorded: no M-Pesa code, no amount paid, no PayPal capture,
     and status `pending` or `cancelled`. It removes the order and its lines.
   - Both are server actions behind `requireAdmin()`, and both call `recordAudit()` after they succeed, with the order
     number, store and reason.
2. **The store owner sees and checks the shopper's code** in the order detail (`components/store/order-detail.tsx`).
   - When the order is pending and carries `mpesa_transaction_code`, the detail shows the code large with a Copy button
     and "Check this code in your M-Pesa messages".
   - **Confirm payment** sets `status = 'paid'` and records in metadata that the merchant confirmed it and which code.
   - **Code is wrong** removes the code and sets `payment_status` back to `pending`, keeping the rejected code in
     metadata. The shopper's order page then asks them to check the code and send it again. The existing cap of 3
     submissions per order stays.
   - The order list row's note shows the code when there is one, instead of only "Customer may have paid".
3. **Delivering an unpaid order asks first.** Setting delivery to Delivered or Partly on a pending order opens a prompt:
   "Did the customer pay on delivery?" with **Mark paid too** and **Deliver only**. Pay on delivery is advertised in the
   default store sections, so it is allowed, never blocked.

All store-owner changes go through `apps/storefront/lib/admin/order-actions.ts` (`requireManagedStore`, scoped by
`store_id`). Pure rules go in `*-logic.ts` files with tests, per AGENTS.md.

## Approaches considered

- **Allow delivering unpaid orders with a prompt (chosen).** Keeps pay on delivery working and makes the store owner
  say whether money came in.
- **Block delivery until paid.** Cleanest books, but breaks the pay-on-delivery promise in the default sections.
- **Leave delivery alone and only show the code.** Cheapest, but the books stay as unreliable as now.

## Left to the builder

- Whether cancelling restores stock, matching what checkout does to inventory (check before building).
- Exact wording on the shopper's order page after a rejected code.
- Whether deleting needs `order_items` removed first or the foreign key cascades (check the migrations).
