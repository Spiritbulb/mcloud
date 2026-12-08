# The store dashboard's shell, like the Reach app: design

Date: 2026-12-08. Follows `2026-12-07-reach-dashboard-design.md` (the dashboard on the Reach kit) and
`2026-12-08-reach-orders-design.md`.

## Why

The store dashboard should feel like **one product with the Reach app** (the user's words). A seller who uses the
app should find things in the same places on the web, and the reverse. Today the web dashboard has a sidebar of
about 19 items in six groups, breadcrumbs, and a drawer on phones. The user, as a new customer, would find that "a
lot to do". The app has four tabs (Orders, Products, Store, Account), and its **Store** tab is one page listing
everything else in sections.

## Goals

- A new seller sees a handful of places, not a list of everything the platform can do.
- The same names and places as the app: **Orders**, **Products**, **Store** (with the app's section names) and
  **Account**. The web adds **Home** (the overview and setup checklist the app doesn't have).
- On a phone, the dashboard navigates like the app: a bottom tab bar.
- No breadcrumbs.

## Non-goals

- Changing any settings page's content, beyond what moves out of the header (below).
- The platform site (`apps/web`): org hub, admin and server pages keep today's shell exactly.
- Changes to the Reach app.

## Anti-goals

- A page that becomes unreachable. Every page reachable today stays reachable: from the sidebar, the Store page,
  Account, or Home.
- A broken old link. Route ids and URLs don't change.
- Being stuck on a phone: every page under Store has a visible way back.

## Approaches

1. **Match the app (chosen by the user).** Five places in the sidebar, a bottom tab bar on phones, a new Store
   page listing everything else. Costs a new page; less-used pages are one tap further away.
2. Keep the sidebar and collapse its groups. Less work, but still looks like a different product from the app,
   and phones keep the drawer.
3. Reveal items as the seller grows (Domain after the first sale, and so on). Things appearing on their own is
   confusing, and it still doesn't match the app.

## Decided

### The five places

| Place | What it is | Route |
|---|---|---|
| Home | Today's overview and setup checklist | settings root (unchanged) |
| Orders | Unchanged | `orders` |
| Products | Unchanged | `products` |
| Store | **New**: one page listing everything else (below) | `store` (new) |
| Account | Today's account settings page, plus what moves out of the header (below) | `account` (unchanged) |

Orders carries a count badge of orders to deliver (`isToFulfil`, the same count as Home's "Deliver N orders"), as
the app's Orders tab does. Hidden at zero.

### Desktop (md and up)

The sidebar, top to bottom:

- The Reach logo (unchanged).
- The store switcher (`ContextSwitcher`, unchanged): sellers with several stores switch here.
- Home, Orders, Products, Store. No group labels.
- At the bottom: **Account**, showing the person's avatar and name, linking to the Account page (replaces the
  account dropdown). Active when on Account.
- An **Upgrade** link above Account on free plans (moves from the header; goes to org Billing, as now).

No header bar. Page titles are already on each page.

### Phone (below md)

- A **bottom tab bar** with the five places (icon and label each, Orders' badge), fixed, respecting the safe area
  (`env(safe-area-inset-bottom)`; the viewport already uses `viewport-fit=cover`). Content scrolls above it.
- No drawer, no hamburger, no left-edge tab.
- No header bar either.
- The store switcher's job moves to the Store page's last section (below): **Switch store** and **All stores**, as
  in the app.

### Back links (replacing the breadcrumbs)

A page listed on the Store page shows a back link above its title, **‹ Store**, on every screen size, and the
sidebar and the tab bar mark Store active there. It follows the page, not where the person came from. Home, Orders,
Products and Account have none (nothing sits under Account). The Editor is exempt (our call): it has its own
toolbar and full-height layout, and the sidebar or tab bar is its way back.

### The Store page

The kit's `Section` and `Row` (as on Home and Orders), each row with a short subtitle or its current value, and a
chevron. Sections and rows, in order:

1. **Selling on Reach**: Reach (today's `reach` page).
2. **Your storefront**: Look, Editor, Blog, Domain (value: the custom domain, else "Not set"), Visit storefront
   (opens the public site in a new tab).
3. **Selling**: Services, Customers, Reviews, Delivery options, Track orders.
4. **Team and numbers**: Analytics, Members.
5. **Settings**: General, and **Integrations** (subtitle "Payments, notifications and socials"). One row, because
   the Integrations page keeps its title and its own tabs (our call: no page content changes).
6. **Plan and billing**: Billing (org Billing on the web, as now), with the plan name as its value.
7. **Your stores**: **Switch store** (only with more than one store; a list of the person's stores, the same ones
   the desktop switcher shows) and **All stores** (always; the org's stores on the web, where sellers add a store).
   On every screen size (our call: simple, and harmless on desktop). The org hub stays reachable from All stores and
   from the sidebar logo on desktop.

Plan badges (`plan: 'hobby'`) and Beta badges show on these rows as they show in the sidebar today. Values are only
ones already on the store row the layout loads (domain, plan); everything else gets a fixed subtitle, so the page
costs no extra queries.

### Account page

Today's account settings, plus a section with what leaves the header and the account dropdown: Support, Contact,
Documentation, Changelog, System status (all open outside), and **Sign out**. On free plans, an Upgrade row.

### Kit (`packages/ui/src/kit/app-shell.tsx`)

The new behaviour is opt-in, so `apps/web` is unchanged:

- Breadcrumbs become optional; with none and no actions, no header bar is drawn.
- A phone bottom tab bar, on when the caller passes tabs; it replaces the drawer.
- A back link (label and href) rendered above the page.
- A sidebar footer slot for the account link (and Upgrade), instead of the account dropdown.

### Nav model (`packages/verticals/src/nav.ts`)

The five places and the Store page's sections both come from the nav model, so names stay in one place and the
existing tests on it keep guarding them. `settingsSections` (`settings-nav-logic.ts`) works out which place is
active for any tab (a Store page's tab marks Store active; `account` marks Account).

## Constraints

- AGENTS.md: settings pages don't gate themselves (layout does); the kit imports nothing from apps; pure logic in
  `*-logic.ts` with sibling tests; sizes in rem (the dashboard root is 110% from 768px up).
- Anything handed to `SettingsShell` reaches the browser (`settings-access.test.ts`).
- The Editor (`BARE_TABS`) keeps its own full-height layout. It shows the bottom tab bar on phones like every
  other page (our call: it stays reachable and leaving it is one tap).
- Reach look: tokens from `reach-theme.css`; light and dark both pass AA (`reach-theme.test.ts`).

## Left to the builder

- The kit's prop names and how the tab bar and footer are composed.
- How the Orders badge count is loaded (it must not slow every page; a client fetch after load is fine).
- Icons, spacing, active-state styling within the kit's look.
- Whether the Store page's subtitles are one line each or values only.
