# Orders on the Reach kit: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The store dashboard's Orders page becomes a Reach page: To do / Done / All lists of rows that show each order's state and carry its next step (Mark paid, Mark delivered) with Undo, and a link can open one order.

**Architecture:** Pure stage and query logic in `order-logic.ts` decides which list an order belongs to, its next step and its note, and describes each list as a small filter tree that is both evaluated in TypeScript (tests) and rendered to a PostgREST `.or()` string (server), so the two readings cannot drift. Three thin server actions load To do (uncapped), a paged view, and one order by number. The page is rewritten on the kit's `Section`, `Row` (gaining `leading` and `action` slots), `SegmentedControl`, `Sentence` and a new kit toast.

**Tech Stack:** Next 16 App Router, React 19, Tailwind 4, TypeScript 6, Supabase (service-role, PostgREST), `sonner`, `node:test`. Reach app: Expo/React Native (`~/reach`).

**Spec:** `docs/superpowers/specs/2026-12-08-reach-orders-design.md`

## Global Constraints

- `UNPAID_AFTER_DAYS = 7`. Pending orders this old or older are stage `not-paid`, in Done.
- Labels: "Waiting for payment", "Paid · Not delivered", "Paid · Partly delivered", "Delivered", "Not paid", "Refunded", "Cancelled". Buttons: "Mark paid", "Mark delivered". On-screen word is "Delivered", never "Fulfilled"; database values unchanged.
- Notes: to-confirm → "Customer may have paid. Check your M-Pesa messages."; underpaid KES → "Customer paid KES 500 of 850" (amounts via `toLocaleString`); underpaid other currency → "Customer paid less than the total".
- Page note (To do and Done): "Orders not paid within 7 days move to Done as Not paid."
- Toasts: "#1042 marked paid." / "#1042 marked delivered." (other changes: "#1042 marked <label lowercased>.") with an "Undo" action, ~6 s; failure "Couldn't update #1042. Try again."; not found "Order #1042 wasn't found in this store."
- Empty To do: "Nothing to do. New orders show up here." plus a link to All; sentence "Nothing waiting right now." No zero counts anywhere (no "0 to deliver").
- AGENTS.md: no DB reads from the browser; `requireManagedStore` then `.eq('store_id', gate.storeId)` on every query; client order ids are the order **number**, looked up scoped to the store; kit (`packages/ui`) imports nothing from apps; sizes in rem; pure logic in `*-logic.ts` with sibling `.test.ts`; match each file's style (order files: 4 spaces, no semicolons, single quotes).
- `isToFulfil`, `isToConfirm`, `isUnderpaid` (`@mcloud/merchant/order-rules`) stay the source of truth; Home's "Deliver N orders" (`isToFulfil`) and To do's "To deliver" must count the same orders.
- Every existing `?filter=` value keeps working (`ORDER_FILTERS` unchanged).
- Commits: `type(scope): summary`, no Co-Authored-By lines. Run checks with `--concurrency=1` (low-RAM machine).

## Review Focus

1. **Null `fulfillment_status` on a paid order.** It must be in To deliver (as `isToFulfil` says). PostgREST `neq.fulfilled` drops NULLs, so the To do filter needs `fulfillment_status.is.null` too. Test in Task 1 (`matches` and `toPostgrest` for a null row).
2. **An order exactly 7 days old.** It is `not-paid` (boundary `>=`), and the server cutoff (`created_at.lt`) agrees. Test in Task 1.
3. **Undo after the row has moved lists, or a second tap while saving.** Undo restores the previous value and the row returns to its list; the row's buttons are disabled while its save is in flight. Test of the pure reducer in Task 4.
4. **`?order=` with junk, another store's number, or a number on an old page of Done.** Junk and other stores' numbers show the not-found notice (the lookup is store-scoped); an old Done order is shown at the top of Done, opened. Tests in Task 1 (`initialView`) and Task 3 (lookup scoped by `store_id`).
5. **Legacy `status` values (e.g. `fulfilled`, `partially_paid`).** Labelled with `statusLabel`, no button, listed in Done (not lost from every list). Test in Task 1.

---

### Task 1: Order stages, notes and list filters (pure)

**Files:**
- Modify: `apps/storefront/components/store/order-logic.ts`
- Test: `apps/storefront/components/store/order-logic.test.ts`

**Interfaces:**
- Consumes: `isToFulfil`, `isToConfirm`, `isUnderpaid` from `@mcloud/merchant/order-rules`; existing `statusLabel`, `formatMoney`, `ORDER_FILTERS`, `OrderFilter`, `parseOrderFilter`.
- Produces:
  - `UNPAID_AFTER_DAYS = 7`
  - `type OrderStage = 'awaiting-payment' | 'to-deliver' | 'delivered' | 'not-paid' | 'refunded' | 'cancelled' | 'other'`
  - `type StageFacts = { status: string; fulfillment_status: string | null; created_at: string | null; payment_status?: string | null; amount_paid?: string | number | null; total: number | string; currency: string }`
  - `orderStage(o: StageFacts, now: number): OrderStage`
  - `stageLabel(o: StageFacts, now: number): string`
  - `type OrderChange = { field: 'status' | 'fulfillment_status'; value: string; label: string }`
  - `nextStep(o: StageFacts, now: number): OrderChange | null` (Mark paid → `{ field: 'status', value: 'paid', label: 'Mark paid' }`; Mark delivered → `{ field: 'fulfillment_status', value: 'fulfilled', label: 'Mark delivered' }`)
  - `otherChanges(o: StageFacts, now: number): OrderChange[]` (the detail's buttons: only those that change something; labels "Mark delivered", "Mark partly delivered", "Not delivered yet", "Mark paid", "Back to waiting for payment", "Refunded", "Cancelled")
  - `orderNote(o: StageFacts, now: number): string | null`
  - `type OrderTab = 'todo' | 'done' | 'all'`; `tabOf(o, now): 'todo' | 'done'`
  - `todoGroups<T extends StageFacts>(orders: T[], now): { awaiting: T[]; toDeliver: T[] }` (each oldest first)
  - Filter tree: `type Cond = [col: 'status' | 'fulfillment_status' | 'created_at', op: 'eq' | 'neq' | 'in' | 'is' | 'lt' | 'gte', value: string | readonly string[] | null]`; `type OrderQuery = readonly (readonly Cond[])[]` (OR of ANDs)
  - `type OrderView = 'todo' | 'done' | 'all' | 'paid' | 'fulfilled' | 'cancelled'`
  - `orderViewQuery(view: OrderView, now: number): OrderQuery | null` (`null` = no filter)
  - `matches(q: OrderQuery, o: StageFacts): boolean`
  - `toPostgrest(q: OrderQuery): string` (for `.or()`: each AND group as `and(a,b)`, single conditions bare, `in` as `in.(x,y)`, `is` as `is.null`, timestamps ISO)
  - `ordersSentence(groups: { awaiting: number; toDeliver: number }, hrefs: { awaiting: string; toDeliver: string }): SentencePart[]` (from `@mcloud/ui/kit/reach/sentence-logic`)
  - `type InitialView = { tab: OrderTab; filter: OrderFilter | null; scrollTo: 'awaiting' | 'to-deliver' | null; order: string | null }`; `initialView(params: { filter?: string | string[]; order?: string | string[] }): InitialView`
- Remove `orderStats` (the stat strip goes) once Task 5 no longer imports it; keep `filterOrders`, `filterCounts` only if still used after Task 5 (grep).

- [ ] **Step 1: Write the failing tests** (append to `order-logic.test.ts`; `NOW = Date.parse('2026-12-08T12:00:00Z')`, `ago(days)` helper returning an ISO string)

```ts
const o = (p: Partial<StageFacts>): StageFacts => ({ status: 'pending', fulfillment_status: 'unfulfilled', created_at: ago(1), total: 850, currency: 'KES', ...p })

test('stages', () => {
    assert.equal(orderStage(o({}), NOW), 'awaiting-payment')
    assert.equal(orderStage(o({ created_at: ago(7) }), NOW), 'not-paid', 'exactly 7 days is not paid')
    assert.equal(orderStage(o({ created_at: ago(6.99) }), NOW), 'awaiting-payment')
    assert.equal(orderStage(o({ status: 'paid' }), NOW), 'to-deliver')
    assert.equal(orderStage(o({ status: 'paid', fulfillment_status: null }), NOW), 'to-deliver', 'null fulfilment is undelivered')
    assert.equal(orderStage(o({ status: 'paid', fulfillment_status: 'partially_fulfilled' }), NOW), 'to-deliver')
    assert.equal(orderStage(o({ status: 'paid', fulfillment_status: 'fulfilled' }), NOW), 'delivered')
    assert.equal(orderStage(o({ status: 'refunded' }), NOW), 'refunded')
    assert.equal(orderStage(o({ status: 'cancelled' }), NOW), 'cancelled')
    assert.equal(orderStage(o({ status: 'fulfilled' }), NOW), 'other')
    assert.equal(tabOf(o({ status: 'fulfilled' }), NOW), 'done', 'legacy statuses are listed in Done')
})

test('labels and next step', () => {
    assert.equal(stageLabel(o({ status: 'paid', fulfillment_status: 'partially_fulfilled' }), NOW), 'Paid · Partly delivered')
    assert.equal(stageLabel(o({ status: 'partially_paid' }), NOW), 'Partially paid')
    assert.deepEqual(nextStep(o({}), NOW), { field: 'status', value: 'paid', label: 'Mark paid' })
    assert.deepEqual(nextStep(o({ status: 'paid' }), NOW), { field: 'fulfillment_status', value: 'fulfilled', label: 'Mark delivered' })
    for (const p of [{ status: 'paid', fulfillment_status: 'fulfilled' }, { created_at: ago(8) }, { status: 'cancelled' }, { status: 'fulfilled' }])
        assert.equal(nextStep(o(p), NOW), null, JSON.stringify(p))
    assert.ok(!otherChanges(o({ status: 'paid' }), NOW).some((c) => c.field === 'status' && c.value === 'paid'), 'never offers the current value')
})

test('notes', () => {
    assert.equal(orderNote(o({ created_at: ago(0.1), payment_status: 'submitted' }), NOW), 'Customer may have paid. Check your M-Pesa messages.')
    assert.equal(orderNote(o({ payment_status: 'underpaid', amount_paid: '500' }), NOW), 'Customer paid KES 500 of 850')
    assert.equal(orderNote(o({ payment_status: 'underpaid', amount_paid: '500', currency: 'USD', total: 10 }), NOW), 'Customer paid less than the total')
    assert.equal(orderNote(o({ status: 'paid' }), NOW), null)
})

const FIXTURES = [/* every o({...}) used above, plus paid+null, paid+fulfilled, pending at ago(7), ago(6.99), refunded, cancelled, legacy 'fulfilled' */]

test('each view filter agrees with the stage logic', () => {
    for (const f of FIXTURES) {
        assert.equal(matches(orderViewQuery('todo', NOW)!, f), tabOf(f, NOW) === 'todo', JSON.stringify(f))
        assert.equal(matches(orderViewQuery('done', NOW)!, f), tabOf(f, NOW) === 'done', JSON.stringify(f))
        for (const v of ['paid', 'fulfilled', 'cancelled'] as const)
            assert.equal(matches(orderViewQuery(v, NOW)!, f), filterOrders([f], v, NOW).length === 1, `${v} ${JSON.stringify(f)}`)
    }
    assert.equal(orderViewQuery('all', NOW), null)
})

test('toPostgrest', () => {
    const cutoff = new Date(NOW - 7 * 86_400_000).toISOString()
    assert.equal(toPostgrest(orderViewQuery('todo', NOW)!),
        `and(status.eq.paid,fulfillment_status.is.null),and(status.eq.paid,fulfillment_status.neq.fulfilled),and(status.eq.pending,created_at.gte.${cutoff})`)
    assert.match(toPostgrest(orderViewQuery('done', NOW)!), /status\.in\.\(/)
})

test('todo groups: oldest first, split by stage', () => {
    const a1 = o({ created_at: ago(1) }), a3 = o({ created_at: ago(3) }), a2 = o({ created_at: ago(2) })
    const p = o({ status: 'paid' }), done = o({ status: 'paid', fulfillment_status: 'fulfilled' })
    const g = todoGroups([a1, p, a3, done, a2], NOW)
    assert.deepEqual(g.awaiting, [a3, a2, a1])
    assert.deepEqual(g.toDeliver, [p])
})

test('sentence: no zeros', () => {
    const H = { awaiting: '#a', toDeliver: '#d' }
    assert.equal(joinParts(ordersSentence({ awaiting: 2, toDeliver: 3 }, H)), '3 to deliver and 2 waiting for payment.')
    assert.equal(joinParts(ordersSentence({ awaiting: 0, toDeliver: 1 }, H)), '1 to deliver.')
    assert.equal(joinParts(ordersSentence({ awaiting: 1, toDeliver: 0 }, H)), '1 waiting for payment.')
    assert.equal(joinParts(ordersSentence({ awaiting: 0, toDeliver: 0 }, H)), 'Nothing waiting right now.')
})

test('initialView from the URL', () => {
    assert.deepEqual(initialView({}), { tab: 'todo', filter: null, scrollTo: null, order: null })
    assert.deepEqual(initialView({ filter: 'to-fulfil' }), { tab: 'todo', filter: null, scrollTo: 'to-deliver', order: null })
    assert.deepEqual(initialView({ filter: 'pending' }), { tab: 'todo', filter: null, scrollTo: 'awaiting', order: null })
    assert.deepEqual(initialView({ filter: 'underpaid' }), { tab: 'todo', filter: 'underpaid', scrollTo: null, order: null })
    assert.deepEqual(initialView({ filter: 'cancelled' }), { tab: 'all', filter: 'cancelled', scrollTo: null, order: null })
    assert.deepEqual(initialView({ filter: 'all' }), { tab: 'all', filter: null, scrollTo: null, order: null })
    assert.deepEqual(initialView({ filter: 'nonsense' }), { tab: 'todo', filter: null, scrollTo: null, order: null })
    assert.equal(initialView({ order: '1042', filter: 'paid' }).order, '1042', 'order wins over filter')
    assert.equal(initialView({ filter: 'paid', order: '1042' }).filter, null)
    assert.equal(initialView({ order: ['1042', 'x'] }).order, '1042')
    assert.equal(initialView({ order: '' }).order, null)
})
```

`to-confirm` and `underpaid` filters read from To do's data (`tab: 'todo'`, `filter` set); `paid`, `fulfilled`, `cancelled` read from the server-filtered paged view (`tab: 'all'`, `filter` set).

- [ ] **Step 2: Run** `cd apps/storefront && node --import ../../scripts/ts-resolve.mjs components/store/order-logic.test.ts`. Expected: FAIL (exports missing).
- [ ] **Step 3: Implement** the Produces list in `order-logic.ts`. `orderStage` and `orderNote` call the shared rules (`isToFulfil`, `isToConfirm`, `isUnderpaid`) rather than restating them. Done's query is the complement of To do: `status not in (paid, pending)`, OR paid+fulfilled, OR pending+`created_at.lt.cutoff`. The `paid`/`fulfilled`/`cancelled` queries are today's `filterOrders` rule (status or fulfilment equals the value).
- [ ] **Step 4: Run** the test again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(storefront): order stages, next steps and list filters for the new Orders page`

### Task 2: Kit: Row slots and a toast

**Files:**
- Modify: `packages/ui/src/kit/reach/row.tsx`
- Create: `packages/ui/src/kit/toast.tsx`
- Modify: `apps/storefront/app/(merchant)/layout.tsx` (mount `<Toaster />` at the end of `<body>`)
- No unit test: these are markup only. Verified by typecheck/lint here and Task 6's screenshots (Home's rows unchanged, order rows on a phone).

**Interfaces:**
- Produces:
  - `Row` gains `leading?: ReactNode` (replaces the icon circle when given) and `action?: ReactNode` (shown right of `value`). With `action`, the root is a `<div>` holding the clickable body (`Link` or `<button>`, `flex-1`) and the action as a **sibling**, so no interactive element is nested in another. Below `md` the row wraps and the action takes the full width under the text (`max-md:flex-wrap`, action `max-md:w-full`). Without `action`, output is unchanged (Home's rows must look the same).
  - `Row` also gains `id?: string` (anchor for `?order=` scroll) and `expanded?: boolean` (sets `aria-expanded` on the clickable body when it is a button).
  - `@mcloud/ui/kit/toast`: `Toaster()` (client; sonner `Toaster` with `position="bottom-center"`, styles via `rgb(var(--popover))`, `rgb(var(--popover-foreground))`, `rgb(var(--border))`, `var(--radius)`, so the app's `.dark` tokens apply without a theme prop) and re-export `toast` from `sonner`.
- Leave `packages/ui/src/sonner.tsx` alone (unused; note it in `docs/CLEANUP.md` as dead, with the reason it renders wrongly here).

- [ ] **Step 1:** Implement both. `npx turbo run typecheck lint --filter=@mcloud/ui --filter=@mcloud/storefront --concurrency=1`. Expected: PASS, no new warnings.
- [ ] **Step 2:** Grep `Row` callers (`grep -rn "<Row" apps packages --include=*.tsx`) and confirm none pass the new props yet and Home renders unchanged (Task 6 screenshots it).
- [ ] **Step 3: Commit** `feat(ui): Reach Row takes a leading slot and an action, and the kit has a toast`

### Task 3: Server actions

**Files:**
- Modify: `apps/storefront/lib/admin/order-actions.ts`
- Test: `apps/storefront/lib/admin/order-actions.test.ts` (create; see Step 1)

**Interfaces:**
- Consumes: `orderViewQuery`, `toPostgrest`, `OrderView` (Task 1).
- Produces (all `'use server'`, all start with `requireManagedStore(storeId)` and scope by `.eq('store_id', gate.storeId)`; columns = today's `ORDER_COLUMNS` plus `amount_paid:metadata->>mpesa_amount_paid`):
  - `type OrderRow` (exported type, the selected columns) and `type ItemRow = { order_id: string; title: string; image_url: string | null }`
  - `listTodoOrders(storeId: string): Promise<{ ok: true; orders: OrderRow[]; itemRows: ItemRow[] } | { ok: false; error: string }>` (no row cap; `.or(toPostgrest(orderViewQuery('todo', Date.now())))`)
  - `listOrders(storeId: string, opts: { view: Exclude<OrderView, 'todo'>; before?: string }): Promise<{ ok: true; orders: OrderRow[]; itemRows: ItemRow[]; hasMore: boolean } | { ok: false; error: string }>` (100 per page: fetch 101, `hasMore` from the 101st; `.lt('created_at', before)` when given; order `created_at desc`)
  - `getOrder(storeId: string, orderNumber: string): Promise<{ ok: true; order: OrderRow | null; itemRows: ItemRow[] } | { ok: false; error: string }>` (`.eq('order_number', orderNumber)`; `orderNumber` trimmed, max 64 chars, else `order: null` without querying)
  - `listOrderItems`, `setOrderStatus` unchanged.
- The item-rows batch is one private helper used by all three.

- [ ] **Step 1: Failing test.** Extract the query building into an exported pure helper in a sibling non-`'use server'` file, `apps/storefront/lib/admin/order-queries.ts`: `applyView(q: QueryLike, view: OrderView, now: number, before?: string): QueryLike` where `QueryLike` has `or/lt/eq/order/limit` returning itself. Test with a recording fake: `todo` calls `or` with Task 1's todo string and no `limit`; `done` with `before` calls `lt('created_at', before)` and `limit(101)`; `all` calls no `or`. A second test pins scoping: a recorded `getOrder`-style build includes `eq('store_id', ...)` and `eq('order_number', '1042')`.
- [ ] **Step 2: Run** `cd apps/storefront && node --import ../../scripts/ts-resolve.mjs lib/admin/order-queries.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `order-queries.ts`, then the three actions on it.
- [ ] **Step 4: Run** the test, then `npx turbo run typecheck test --filter=@mcloud/storefront --concurrency=1`. Expected: PASS (the old page still compiles against `listOrders(storeId, { view: 'all' })`; update its one call).
- [ ] **Step 5: Commit** `feat(storefront): order actions for To do, paged views and one order by number`

### Task 4: Changes with Undo (pure reducer + hook)

**Files:**
- Create: `apps/storefront/components/store/order-changes-logic.ts`, `order-changes-logic.test.ts`
- Create: `apps/storefront/components/store/use-order-changes.ts`

**Interfaces:**
- Consumes: `OrderChange` (Task 1), `setOrderStatus` (existing), `toast` (Task 2).
- Produces:
  - `type Pending = Record<string, true>` (order ids saving)
  - `applyChange<T extends { id: string; status: string; fulfillment_status: string | null }>(orders: T[], id: string, change: Pick<OrderChange, 'field' | 'value'>): { orders: T[]; previous: Pick<OrderChange, 'field' | 'value'> | null }` (`previous` null when the id is unknown or the value is already set)
  - `useOrderChanges(storeId: string, setOrders: Dispatch<SetStateAction<OrderRow[]>>): { pending: Pending; change(order: OrderRow, c: OrderChange): void }`: applies optimistically, saves, reverts and toasts the failure copy on error, otherwise toasts "#<n> marked <x>." with Undo (6000 ms) that applies and saves `previous`; ignores a change for an id already in `pending`.

- [ ] **Step 1: Failing tests** for `applyChange`:
  - Mark delivered on a paid, `unfulfilled` order → that order has `fulfillment_status: 'fulfilled'`, `previous` is `{ field: 'fulfillment_status', value: 'unfulfilled' }`, other orders are the same objects.
  - Applying `previous` to the result gives back an order deep-equal to the original.
  - A paid order with `fulfillment_status: null` → `previous.value === 'unfulfilled'` (`setOrderStatus` cannot write null; `unfulfilled` is in `FULFILLMENT_STATUSES` and reads the same).
  - Unknown id, or a value already set → `previous: null`, list deep-equal to the input.
- [ ] **Step 2: Run**; FAIL. **Step 3: Implement** the reducer and the hook. **Step 4: Run**; PASS.
- [ ] **Step 5: Commit** `feat(storefront): order changes save at once and can be undone`

### Task 5: The Orders page

**Files:**
- Modify (rewrite): `apps/storefront/components/store/order-settings.tsx` (page shell, tabs, lists, paging, `?order=` handling)
- Create: `apps/storefront/components/store/order-row.tsx` (`OrderRow` and `ProductStack`, `Thumb` moved here) and `order-detail.tsx` (the opened order)
- Modify: `apps/storefront/app/(merchant)/org/[orgSlug]/[storeSlug]/settings/orders/page.tsx` (pass `initialView(await searchParams)`; `searchParams` type gains `order`)

**Interfaces:**
- Consumes: Tasks 1 to 4.
- Produces: `OrderSettings({ storeId, currency, initial }: { storeId: string; currency: string; initial: InitialView })`.

Behaviour (all from the spec; copy from Global Constraints):
- Header: `PageHeader` "Orders" (keep `help={helpFor('orders')}`), `Sentence` from `ordersSentence` (links scroll to `#waiting-for-payment` / `#to-deliver`), `SegmentedControl` To do / Done / All, the 7-day note under it on To do and Done.
- To do: `listTodoOrders` once on mount; `Section` "Waiting for payment" (`id="waiting-for-payment"`) then "To deliver" (`id="to-deliver"`) from `todoGroups`; empty copy when both empty. With `initial.filter` `to-confirm`/`underpaid`: one `Section` titled `statusLabel(filter)` of the matching To do orders, with "Show all orders" (resets to plain To do and drops `filter` from the URL via `router.replace`).
- Done / All / `paid`/`fulfilled`/`cancelled`: `listOrders(storeId, { view })` on first show; "Show more" appends with `before` = last row's `created_at`; hidden when `!hasMore`. Single-filter lists get the same "Show all orders" heading treatment.
- Rows: `OrderRow` = kit `Row` with `leading={<ProductStack/>}`, title `#<number> · <phone ?? email>` (just `#<number>` with neither), subtitle `<itemCount> · <stageLabel> · <date en-KE day+short month>` and the note on its own line, `value=formatMoney`, `action` = a primary `Button` from `nextStep` (disabled while `pending[id]`), `id="order-<number>"`. A click on the row toggles the detail (loads items via `listOrderItems` as today); the action never toggles.
- Detail (`OrderDetail`): contact, items, customer note, totals as today; then `otherChanges` as secondary buttons, each through `change`. No `Select`.
- After a change, the row moves to its new list (recompute groups from state; on To do a row that leaves To do is removed and, if Done is loaded, prepended there).
- `?order=`: on mount call `getOrder`; found → set tab to `tabOf(order)`, ensure it is in that list's state (prepend if missing), open it, `scrollIntoView` the `#order-<number>` row; not found or error → `Notice` with the not-found copy on To do.
- Loading: kit skeleton rows inside the Section card; errors: `LoadError` with retry, per list.

- [ ] **Step 1:** Rewrite the files. Remove now-unused exports from `order-logic.ts` (`orderStats`; `filterCounts` if unused) after a repo-wide grep, and their tests.
- [ ] **Step 2:** `npx turbo run typecheck lint test --filter=@mcloud/storefront --filter=@mcloud/ui --concurrency=1`. Expected: PASS, storefront warnings not above the current 102.
- [ ] **Step 3: Commit** `feat(storefront): Orders shows what to do next, with Mark paid and Mark delivered on each order`

### Task 6: Reach app link, docs and checks

**Files:**
- Modify: `~/reach/src/app/deliver/web-orders.tsx` (separate repo, branch `feat/open-tapped-order` off `main`)
- Modify: `docs/CLEANUP.md` (Task 2's dead `sonner.tsx` note; §2.12 if Orders still uses anything listed there), `docs/architecture.md` only if it describes the Orders page's tabs

- [ ] **Step 1:** In the Reach app, `onPress` opens `` `${settingsPath}/orders?order=${encodeURIComponent(item.order_number)}` ``. Run the Reach repo's own checks (`npm run lint` and `npx tsc --noEmit` in `~/reach`). Commit there `feat(vendor): a tapped web order opens that order`. Do not push; the web side ships first.
- [ ] **Step 2:** Docs as listed. Commit `docs: Orders on the Reach kit`.
- [ ] **Step 3:** `npx turbo run typecheck lint test --concurrency=1`, then `NODE_ENV=production npx turbo run build --concurrency=1`. Expected: all pass.
- [ ] **Step 4:** With the `run-mcloud` skill (dev server only, nothing else running), screenshots at 1280 px and 390 px, light and dark: To do with both sections, a row after Mark delivered with the Undo toast, an opened order, Done with "Show more", `?filter=to-fulfil`, `?order=<an old delivered order>`, `?order=nope`, and Home (to confirm its Rows are unchanged). Check: no "Fulfilled" on the page, no zero counts, the action button full width on the phone.
