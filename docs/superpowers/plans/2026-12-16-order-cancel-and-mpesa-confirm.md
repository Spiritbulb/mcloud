# Admin cancel and manual M-Pesa confirm Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Platform admins can cancel or delete orders (audited); store owners see a shopper's M-Pesa code and confirm
or reject it; delivering an unpaid order asks whether the customer paid on delivery.

**Architecture:** Pure rules in `*-logic.ts` files with sibling tests; thin server actions in
`apps/storefront/lib/admin/order-actions.ts` (store owners, `requireManagedStore`) and
`apps/web/app/admin/orders/actions.ts` (platform admins, `users.role = 'admin'` + `recordAudit()`); UI changes in the
existing order detail, the shopper order page and the admin orders list.

**Tech Stack:** Next 16 App Router server actions, React 19, Supabase service-role client, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-16-order-cancel-and-mpesa-confirm-design.md`

## Global Constraints

- Every query on `orders` is scoped by `store_id` in storefront actions; web admin actions check `users.role = 'admin'`
  inside the action (server actions are public POST endpoints).
- Every admin write calls `recordAudit()` after it succeeds.
- Metadata is merged, never replaced: read the row's `metadata`, spread it, change only the keys named here.
- Match each file's indentation and quote style. Tests are `node:test` + `assert/strict`, run with
  `node --import ../../scripts/ts-resolve.mjs <file>` from the workspace dir.
- Cancelling needs no stock step: checkout counts held stock from orders, and `cancelled` is already in
  `UNCOUNTED_ORDER_STATUSES` (`apps/storefront/lib/seats.ts`).
- A store-owner "paid" from this feature is the merchant's word, not a provider's: record it as such in metadata
  (`paid_confirmed_by: 'merchant'`) so it can be told apart from provider-confirmed payments.
- Copy, exact: code panel hint "Check this code in your M-Pesa messages."; buttons "Confirm payment", "Code is wrong";
  prompt title "Did the customer pay on delivery?", buttons "Mark paid too", "Deliver only"; paid-order cancel warning
  "Cancelling does not refund the customer."; shopper text after rejection "The store couldn't find that M-Pesa code.
  Check it and send it again."

## Review Focus

- A code rejected three times: the shopper is at the submission cap and must see "Contact the store", not a form that
  fails (Task 4 test).
- A rejected-then-resent code must notify the store's managers again (Task 1 test).
- Confirm or reject on an order that is no longer pending (paid by STK in the meantime, or cancelled) must change
  nothing (Task 1 and Task 2: conditional `.eq('status', 'pending')` update).
- Delete on an order that had any payment attempt with money or a code, current or rejected, must be refused
  (Task 5 test).
- Cancelling twice, or cancelling a refunded order, must be refused (Task 5 test).

---

### Task 1: Store-side payment rules

**Files:**
- Create: `apps/storefront/lib/order-payment-logic.ts`
- Create: `apps/storefront/lib/order-payment-logic.test.ts`
- Modify: `apps/storefront/lib/mpesa-code-logic.ts`, `apps/storefront/lib/mpesa-code-logic.test.ts`

**Interfaces:**
- Produces:
  - `type Meta = Record<string, unknown>`
  - `confirmPaymentPatch(meta: Meta, userId: string, nowIso: string): Meta` – returns the merged metadata:
    `payment_status: 'paid'`, `paid_confirmed_by: 'merchant'`, `paid_confirmed_by_user: userId`,
    `paid_confirmed_at: nowIso`, and `paid_confirmed_code` = the current `mpesa_transaction_code` when there is one.
  - `rejectCodePatch(meta: Meta): Meta | null` – `null` when there is no `mpesa_transaction_code`; otherwise removes
    it, sets `payment_status: 'code_rejected'`, and appends the code to `mpesa_rejected_codes: string[]`.
  - `needsPaymentPrompt(order: { status: string }, change: { field: string; value: string }): boolean` – true only
    for `field === 'fulfillment_status'`, value `fulfilled` or `partially_fulfilled`, and `order.status === 'pending'`.
  - `codeRejected(meta: unknown): boolean` – `payment_status === 'code_rejected'`.
  - `mpesaCodeSubmission` changes only its `notify`: true when the order has no current `mpesa_transaction_code`.

- [ ] **Step 1: Write the failing tests** in `order-payment-logic.test.ts`:
  - `confirmPaymentPatch keeps other keys and records the code` – input `{ a: 1, mpesa_transaction_code: 'QK1' }`,
    output has `a: 1`, `payment_status: 'paid'`, `paid_confirmed_by: 'merchant'`, `paid_confirmed_code: 'QK1'`.
  - `confirmPaymentPatch without a code has no paid_confirmed_code`.
  - `rejectCodePatch returns null without a code`.
  - `rejectCodePatch moves the code to mpesa_rejected_codes` – `{ mpesa_transaction_code: 'QK2', mpesa_rejected_codes: ['QK1'] }`
    gives no `mpesa_transaction_code`, `mpesa_rejected_codes: ['QK1','QK2']`, `payment_status: 'code_rejected'`.
  - `needsPaymentPrompt` – true for pending + fulfilled and pending + partially_fulfilled; false for paid + fulfilled,
    pending + unfulfilled, and any `status` change.

  In `mpesa-code-logic.test.ts` add `a resend after rejection notifies again`: metadata
  `{ payment_status: 'code_rejected', mpesa_code_submissions: 1, mpesa_rejected_codes: ['QK1'] }` on a pending order
  gives `{ ok: true, notify: true, count: 2 }`; and `the third rejection leaves the shopper at the cap`:
  `mpesa_code_submissions: 3` gives `{ ok: false, reason: 'too_many' }`.

- [ ] **Step 2: Run both test files, expect FAIL** (missing module; `notify` false on resend).
- [ ] **Step 3: Implement** the functions above; in `mpesaCodeSubmission` compute `notify` from the absence of a
  current code instead of `prior === 0`.
- [ ] **Step 4: Run both test files, expect PASS.**
- [ ] **Step 5: Commit** `feat(storefront): rules for confirming and rejecting manual M-Pesa codes`.

### Task 2: Store-owner actions and the code in the order list

**Files:**
- Modify: `apps/storefront/lib/admin/order-actions.ts`
- Modify: `apps/storefront/components/store/order-logic.ts` (+ its existing test file)

**Interfaces:**
- Consumes: Task 1 `confirmPaymentPatch`, `rejectCodePatch`.
- Produces:
  - `ORDER_COLUMNS` gains `mpesa_code:metadata->>mpesa_transaction_code`; `OrderRow` and `StageFacts` gain
    `mpesa_code?: string | null`.
  - `confirmPayment(storeId: string, orderId: string): Promise<ActionResult>` – loads the order by `id` + `store_id`;
    refuses unless `status === 'pending'`; updates `status: 'paid'`, `metadata: confirmPaymentPatch(...)`,
    `updated_at`, with `.eq('status', 'pending')` so a concurrent settle wins.
  - `rejectCode(storeId: string, orderId: string): Promise<ActionResult>` – same load and pending check; error
    "This order has no code to reject." when `rejectCodePatch` returns null; updates `metadata` only, with
    `.eq('status', 'pending')`.
  - `orderNote` returns `M-Pesa code ${code}: check your M-Pesa messages.` when a pending order has `mpesa_code`
    (before the existing "Customer may have paid" rule).

- [ ] **Step 1: Write the failing test** in the order-logic test file: `orderNote shows the shopper's code` – pending
  order with `mpesa_code: 'QK3ABC'` gives `'M-Pesa code QK3ABC: check your M-Pesa messages.'`.
- [ ] **Step 2: Run it, expect FAIL.**
- [ ] **Step 3: Implement** the column, types, `orderNote` change and the two actions.
- [ ] **Step 4: Run the order-logic tests and `npx tsc --noEmit -p apps/storefront`, expect PASS.**
- [ ] **Step 5: Commit** `feat(storefront): let store owners confirm or reject a shopper's M-Pesa code`.

### Task 3: Order detail: code panel and the delivery prompt

**Files:**
- Modify: `apps/storefront/components/store/order-detail.tsx`
- Modify: `apps/storefront/components/store/order-settings.tsx`

**Interfaces:**
- Consumes: Task 1 `needsPaymentPrompt`; Task 2 `confirmPayment`, `rejectCode`, `OrderRow.mpesa_code`.
- Produces: `OrderDetail` gains props `onConfirmPayment: () => void` and `onRejectCode: () => void`.

- [ ] **Step 1: Code panel.** When `order.status === 'pending'` and `order.mpesa_code`, render above the switches: the
  code in large monospace type, a Copy button (`navigator.clipboard.writeText`, catch and ignore a refusal), the hint
  copy, and the two buttons. Disable both while `saving`.
- [ ] **Step 2: Wire the actions** in `order-settings.tsx` the same way `change()` wires `setOrderStatus` (saving flag,
  refresh the row and list on success, show the error string on failure).
- [ ] **Step 3: Delivery prompt.** In `change()`, when `needsPaymentPrompt(order, c)` is true, open a dialog (reuse the
  dialog primitive the settings screens already use from `@mcloud/ui`) with the prompt copy. "Mark paid too" runs
  `confirmPayment` then the fulfilment change; "Deliver only" runs the fulfilment change alone; closing does nothing.
- [ ] **Step 4: Check it in the running app** with the `/run-mcloud` skill: a pending order with a code shows the
  panel; Confirm moves it to "Paid · Not delivered"; setting Delivered on a pending order shows the prompt.
- [ ] **Step 5: Commit** `feat(storefront): show the M-Pesa code and ask before delivering unpaid orders`.

### Task 4: Shopper order page after a rejected code

**Files:**
- Modify: `apps/storefront/lib/order-view.ts` (+ its test file)
- Modify: `apps/storefront/app/api/store/[slug]/orders/[orderNumber]/route.ts` (select `metadata`)
- Modify: `apps/storefront/app/(storefront)/store/[slug]/orders/[orderNumber]/page.tsx`

**Interfaces:**
- Consumes: Task 1 `codeRejected`; `MAX_MPESA_CODE_SUBMISSIONS` from `mpesa-code-logic.ts`.
- Produces: both views gain `codeRejected: boolean` and `canResendCode: boolean`
  (`codeRejected && status === 'pending' && submissions < MAX_MPESA_CODE_SUBMISSIONS`). No other metadata leaves the
  server.

- [ ] **Step 1: Write the failing tests** in the order-view test file: `a rejected code is flagged and resendable`
  (metadata `{ payment_status: 'code_rejected', mpesa_code_submissions: 1 }` → `codeRejected: true, canResendCode: true`);
  `at the cap it is flagged but not resendable` (`mpesa_code_submissions: 3` → `canResendCode: false`);
  `the anonymous view still leaks no metadata` (the basic view's keys are exactly the old keys plus the two flags).
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** the flags; select `metadata` in the route (it stays server-side).
- [ ] **Step 4: Page.** When `codeRejected`, show the rejection copy. If `canResendCode`, show a code input and Send
  button that POSTs `{ orderNumber, code }` to `${STORE_API}/store/${slug}/checkout/mpesa-code` and reloads the order
  on success; otherwise show "Contact the store." The page stays client-side as it is now; no `cookies()` or
  `headers()` (public-cache rule).
- [ ] **Step 5: Run the tests and the storefront typecheck, expect PASS.**
- [ ] **Step 6: Commit** `feat(storefront): let shoppers resend a rejected M-Pesa code`.

### Task 5: Admin order rules and audit vocabulary

**Files:**
- Create: `apps/web/lib/admin-order-logic.ts`, `apps/web/lib/admin-order-logic.test.ts`
- Modify: `apps/web/lib/audit-logic.ts`

**Interfaces:**
- Produces:
  - `type AdminOrderFacts = { status: string | null; metadata: unknown }`
  - `canCancel(o: AdminOrderFacts): boolean` – false for `cancelled` and `refunded`, true otherwise.
  - `canDelete(o: AdminOrderFacts): boolean` – true only when status is `pending` or `cancelled` and metadata has none
    of `mpesa_transaction_code`, `mpesa_rejected_codes`, `mpesa_amount_paid`, `paypal_captured_amount`, and
    `payment_status` is not `paid` or `underpaid`.
  - `cancelReason(raw: unknown): string | null` – trimmed, 3 to 200 characters, else null.
  - `AUDIT_ACTIONS` gains `'order.cancel': 'Order cancelled'` and `'order.delete': 'Order deleted'`; `targetType`
    gains `'order'`.

- [ ] **Step 1: Write the failing tests**: `canCancel` (pending/paid true; cancelled/refunded false); `canDelete`
  (pending with `{}` true; cancelled with `{}` true; paid false; pending with each of the four keys false; pending
  with `payment_status: 'underpaid'` false); `cancelReason` (`'  test order '` → `'test order'`, `'ok'` → null,
  201 chars → null, non-string → null).
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run, plus `audit-logic.test.ts`, expect PASS.**
- [ ] **Step 5: Commit** `feat(web): rules for admin order cancel and delete`.

### Task 6: Admin cancel and delete actions and buttons

**Files:**
- Create: `apps/web/app/admin/orders/actions.ts`
- Modify: `apps/web/app/admin/orders/page.tsx` (select `metadata`, pass `canCancel`/`canDelete` per row, not metadata)
- Modify: `apps/web/components/admin/orders-client.tsx`

**Interfaces:**
- Consumes: Task 5.
- Produces:
  - `cancelOrder(orderId: string, reason: string): Promise<{ ok: true } | { ok: false; error: string }>`
  - `deleteOrder(orderId: string): Promise<{ ok: true } | { ok: false; error: string }>`

- [ ] **Step 1: Actions.** `'use server'`. Each: `getSession()`, then `users.role === 'admin'` as in
  `handoff-recovery/actions.ts`; load the order (`id, order_number, store_id, status, metadata`); refuse with the
  matching rule from Task 5. Cancel updates `status: 'cancelled'`, `updated_at`, and merges
  `metadata.cancelled_by: 'admin'`, `cancel_reason`; guard the update with `.eq('status', order.status)`. Delete
  removes `order_items` for the order, then the order guarded by `.in('status', ['pending','cancelled'])`. After
  success, `recordAudit({ action, targetType: 'order', targetId: order.id, summary: \`${order_number} on store ${store_id}\`, before, after, ip: clientIp(await headers()) })`
  and `revalidatePath('/admin/orders')`.
- [ ] **Step 2: Buttons.** In each row, Cancel (when `canCancel`) opens a small form for the reason, with the paid
  warning when status is `paid`; Delete (when `canDelete`) asks to confirm and names the order number. Show the error
  string inline.
- [ ] **Step 3: Run web typecheck and lint, expect PASS.**
- [ ] **Step 4: Check it in the running app** with `/run-mcloud`: an admin sees the buttons; cancelling writes an
  `admin_audit_log` row.
- [ ] **Step 5: Commit** `feat(web): let admins cancel and delete orders`.

### Task 7: Docs, full checks, push

**Files:**
- Modify: `docs/payments.md` (manual path: confirm, reject, resend; merchant-confirmed paid is recorded as such)
- Modify: `docs/CLEANUP.md` (tick "Admin can't act on orders" and "Manual M-PESA orders marked fulfilled before
  payment"; note the test order on locd26 can now be deleted from the admin page)

- [ ] **Step 1: Update the two docs.**
- [ ] **Step 2: Run** `npx turbo run typecheck lint test --concurrency=1`, expect all tasks successful.
- [ ] **Step 3: Run** `NODE_ENV=production npx turbo run build --concurrency=1 --filter=@mcloud/web --filter=@mcloud/storefront`, expect 2 successful.
- [ ] **Step 4: Commit** `docs: order cancel and M-Pesa confirm` and push to `staging`; watch CI to green.
