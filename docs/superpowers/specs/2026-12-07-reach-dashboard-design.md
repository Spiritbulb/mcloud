# Store dashboard becomes Reach

Date: 2026-12-07. Status: approved. Builds after `2026-12-07-one-vertical-design.md` (NGO and events removed; every store is a shop).

## Why

Reach is taking over storefronts. The store dashboard (store settings, served by `apps/storefront` under
`/org/[orgSlug]/[storeSlug]/settings`) stays on the web, but it is now part of Reach, not MCloud. Today it
looks like MCloud, and its look settings are hard to find: the light/dark choice sits on **Brand**, the
colours for each mode in the **Editor**, and neither page shows the whole picture.

The people it serves: a corner shop in Nakuru getting its first online order, or a small creator selling to
a growing audience. The dashboard should feel friendly and plain-spoken to them, not like a control panel.

## Goals

- The store dashboard looks and reads as Reach: Reach name and mark in the header, the "Market day" look (below).
- The nav uses the same groups as the Reach seller app, so things are in the same place on phone and web.
- One **Look** page holds everything about how the site looks, with colour mode easy to find and explained.
- A new Home page that talks like a person and leads with what to do next, including on day one.

## Non-goals

- Org hub, billing, wallet and admin on `mcloud.co.ke` (apps/web). They stay MCloud for now.
- Merchants' public storefronts. Shoppers keep seeing each store's own theme; this is the seller's side only.
- The Reach mobile app. It moves to the same look later, as separate work.
- A full logo/identity project for Reach. We use the existing lotus mark, recoloured.
- Moving billing to Reach. Later; this design only keeps that move cheap (see Links out).
- Marking Reach orders delivered on the web, or listing them in Orders. Sellers keep doing that in the app.

## Anti-goals (would be a failure even if it works)

- Admin, org or billing pages on apps/web change look.
- A seller who sells mostly through Reach is told they haven't sold anything.
- Stat boxes full of zeros greeting a new seller.
- Half the dashboard in the new look and half in the old for weeks.
- Any change to what store visitors see.

## Approaches considered

1. **Retheme only.** Reach tokens (colour, font, radius) applied to the dashboard; build only the new nav,
   Home and Look. Fast and safe, but pages keep MCloud's structure: MCloud in Reach colours.
2. **New Reach kit, rewrite all ~30 pages.** Truest to the app, cleanest split, but weeks of work with a
   half-old, half-new dashboard meanwhile.
3. **Both, in order (chosen).** Retheme everything first so the whole dashboard is Reach on day one, then
   add a small set of Reach components and build the nav, Home and Look on them. Other pages move to the
   components when someone next works on them.

Chosen: 3, by the user, for getting the look to merchants soon while building the important pages properly.

## How it works today (what this touches)

- All 31 settings pages use the shared kit `@mcloud/ui/kit/*`; the frame is the kit's `AppShell`
  (`settings-shell.tsx`). The kit reads every colour and the radius from CSS variables (`--background`,
  `--primary`, `--sidebar`, `--brand`, `--nav-*`, `--radius`, ...).
- `apps/storefront/app/(merchant)/` contains only the store dashboard. Its `layout.tsx` is the dashboard's
  root layout (fonts, the no-flash `.dark` script, `globals.css`). `globals.css` is a copy of web's.
- Nav model: `packages/verticals/src/nav.ts` (`sectionsFor`), turned into shell sections by
  `settings-nav-logic.ts`. A test forbids "store"/"shop" in any nav label (`nav.test.ts`); it existed for
  NGO sites and goes with them.
- `AppShell` renders the MCloud logo (`ThemedLogo`) with no way to swap it.
- Overview (`settings/page.tsx`, `settings-home-client.tsx`) uses `getStoreOverview` (store-data.ts):
  recent orders, 7-day order count, a 14-day trend, product count, delivery zones, integrations,
  `stores.views` (all-time). The setup checklist is `setup-checklist-logic.ts`.
- Brand page: logo (light, dark), logo size, icon, colour mode (`stores.settings.colorMode`, `auto|light|dark`).
  Editor: colours, "Dark mode colours", fonts. The Reach page (`settings/reach`) has listing, "Where you
  deliver" with the payout M-Pesa number, and store keys.

## Design

### 1. Theme

> **Changed 2026-12-07 after review:** the cream and marigold palette below was too much. The dashboard is now
> plain white and light grey: white cards on a light neutral grey page (`#f6f6f7`), grey sidebar, hover and
> selected nav item, green only for actions, marigold (`--highlight`) only for small highlights such as the
> first-order banner, and a neutral charcoal dark mode. `reach-theme.css` is the source of truth.

- A new stylesheet `apps/storefront/app/(merchant)/reach-theme.css`, imported **after** `globals.css` in the
  merchant layout, overriding the kit's tokens on `:root` (light) and `.dark` (dark). Defining them on the
  root is deliberate: Radix dialogs, menus and selects portal to `<body>` and would miss a wrapper's theme.
  Since `(merchant)` only hosts the dashboard, nothing leaks to apps/web or to public stores.
- `globals.css` stays an exact copy of web's; Reach differences live only in `reach-theme.css`. Update the
  AGENTS.md trap to say so.
- Light palette (from the approved mockup): background cream `#fbf6ec`, sidebar `#f3ead8`, cards white with
  border `#ecdfc5`, text `#1f2a1f`, secondary text `#5b5a4c`, primary/brand deep green `#1f5a3a` (white text),
  highlight marigold `#e8a317` with a soft fill `#ffe3a3` (text `#3b2a00`). Radius larger than today
  (cards ~16px, rows ~12px, buttons pill).
- Dark palette: built from the same hues (deep green-black surfaces, marigold accent, green for primary
  actions), designed and contrast-checked on its own, not an automatic inversion. Follows the device unless
  the person toggles it, as today.
- Font: Nunito via `next/font/google` as the dashboard sans (replacing Geist in the merchant layout); keep
  Geist Mono.
- Every text/background pair meets WCAG AA (4.5:1 body, 3:1 large); check it, don't eyeball it.

### 2. Reach header and links out

- `AppShell` gains an optional `logo` prop (default: today's MCloud `ThemedLogo`), so apps/web is
  unchanged. The dashboard passes the Reach lotus mark (from the Reach app's `Lotus` paths) with the word "Reach".
- Links out to apps/web, all kept for now (our call; no Reach equivalents exist yet) but built through one
  helper (e.g. `reachLinks.ts`) so each can be repointed in one place later:
  - **Billing** (new nav item) and the org links: the logo (`brandHref`), the org breadcrumb and "All stores".
    These are what "org switcher" means here; no new org-switcher control is built. They show the org name,
    not MCloud branding (the org will belong to Spiritbulb, above both Reach and MCloud).
  - Help links (Docs, Changelog, System status, Support, Contact) and the sign-in/sign-out pages: unchanged
    targets, labels without "MCloud" where they have it.

### 3. Nav groups

| Group | Items |
|---|---|
| (top) | Home |
| Sell | Orders, Products, Services, Customers, Reviews, Delivery options, Track orders |
| Your storefront | Look, Editor, Blog, Domain, Visit storefront ↗ |
| Selling on Reach | Reach (one page: listing, where you deliver and payouts, staff keys) |
| Team and numbers | Analytics, Members |
| Settings | General, Integrations (Payments, Notifications, Socials) |
| (bottom) | Billing ↗ |

Notes:
- "Your storefront", as in the app: the no-store/shop label rule is removed with the NGO vertical.
- Route ids stay as they are (`brand` keeps its URL, labelled **Look**), so no redirects are needed.
- Plan and Beta badges behave as today.
- This table is the target for both; the Reach app (which puts Staff keys and Analytics under "Team and
  numbers") adopts it when it moves to the new look. Staff keys stay on the Reach page on web because they
  only grant access to the Reach app (our call).
- When the Look page ships, the Editor's "Dark mode colours" hint changes "(Brand settings)" to "(Look)".

### 4. Reach components

A small set in `packages/ui/src/kit/reach/` (shared, token-driven, no app imports), mirroring the app kit:
`Section` (caption + rounded group), `Row` (icon, title, subtitle, value, chevron; link or button),
`Sentence` (paragraph with inline linked numbers), `SegmentedControl`. Tested pure logic in sibling
`*-logic.ts` files where there is any.

### 5. Home

Replaces the Overview content (the route stays `settings/`).

1. Greeting by the time of day in Kenya: "Morning, {first name} 👋", "Afternoon" or "Evening" (changed from Habari/Karibu after review), then the store card: logo and name, open or closed, link and visit.
2. **Sentence** summarising the week, each number linking to its page. With sales: "This week 38 people
   visited your shop and you sold KES 1,450 from 1 order." When some of it came through Reach: "...you sold
   KES 2,350, KES 900 of it through Reach." Before any sales: "Your shop is live. 12 people
   have looked so far. Share your link and your first order could come today." Never a row of zeros.
3. **First-order banner** (marigold) when the store's first ever paid order arrives, whether on its own site
   or through Reach, until it is opened. For a Reach order it says so and points to the app.
4. **To do** rows: paid orders not yet delivered ("Deliver 2 orders ›"), anything else that needs the seller.
   Hidden when empty.
5. **Grow your shop** rows: the existing setup checklist steps (`setup-checklist-logic.ts`), done ones ticked.
   Leads the page before the first sale; can be hidden as today.

To do, first release (our call; more kinds later, each its own query and copy):
- paid orders on the store's own site not yet delivered ("Deliver 2 orders ›", to Orders);
- paid Reach orders not yet delivered ("Deliver 1 Reach order. Open the Reach app ›");
- the plan's monthly order limit reached or near (today's `order_nudge`, which is about money, so it must stay visible);
- Reach listing needs the seller: rejected, or no payout M-Pesa number set (listed stores only).
Out-of-stock products and reviews awaiting a reply are left for later.

What happens to the rest of today's Overview (our call):
- Trend panel, stat strip, conversion panel, recent orders: removed from Home; Analytics and Orders keep the detail.
- Live/Offline status and the copy-link button: move next to the store name under the greeting; the
  "Share your link" grow row uses the same copy action.
- `ThemeUpgradePanel`: moves to the Look page.
- The greeting shows a town only when the store has one (its Reach area); otherwise just the store name.

Copy lives in a `home-logic.ts` with tests, like the checklist.

**Reach sales on Home (read only).** Reach orders belong to the marketplace store (`REACH_STORE_ID`), so
`getStoreOverview` never sees them. Home reads the store's rows in `reach_vendor_payouts` (through its
`reach_vendors` row) on the server, scoped to that store: the seller's share (their own prices, not Reach's
markup or fees) for the week's paid Reach orders, and how many are still `held` (not yet marked delivered).
The payout row has `amount_kes`, `status`, `vendor_id` and `order_id` but no date, so the week is taken
from the linked order's `created_at` (only that column). Amounts are always KES: when the store's currency
is not KES, the sentence states Reach sales separately ("and KES 900 through Reach") instead of adding them
to the store's own total (our call). No other order details, buyer data or other vendors' lines are read. Stores that have never listed on Reach skip
the query. Nothing on the web changes a Reach order's state.

### 6. Look page

Replaces Brand (same route, labelled Look).

- Logo (light and dark), logo size, icon: as today.
- **Colour mode** as a three-way switch: Auto / Light / Dark, with a preview showing the store's light and
  dark colour sets side by side and which one visitors will see.
- Colours and fonts: summary swatches and an "Edit in Editor" button, as today.

Editor: the same Auto / Light / Dark switch at the top of its colour groups, writing the same
`settings.colorMode` (one setting, two places to change it). The "Dark mode colours" hint is already fixed.

## Rollout

1. Theme + header + nav (the whole dashboard becomes Reach at once).
2. Home.
3. Look page and the Editor switch.

Each step ships on its own and leaves the dashboard consistent.

## Constraints

- Follow AGENTS.md: settings pages don't gate themselves (layout does); no DB reads from the browser;
  public store pages untouched; packages don't import apps.
- `next/font/google` fetches at build; the build already needs network for fonts.
- CI: `npx turbo run typecheck lint test` (with `--concurrency=1` on this machine); the
  settings-access test and checklist tests must pass.

## Left to the builder

- Exact dark palette values (within the rules above) and the remaining token mappings.
- The week's visitor count source (`stores.views` is all-time; the analytics data has per-day views).
- Component APIs for Section/Row/Sentence/SegmentedControl.
- Whether the first-order banner's "opened" state is stored or derived.
- The app link in Reach to-do rows (store listing or a deep link), and its wording on desktop.
- Whether the Reach sales read is a new `@mcloud/merchant` function or part of `getStoreOverview`.
