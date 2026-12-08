# One vertical: remove NGO and events

Date: 2026-12-07. Status: approved.

## Why

Reach is taking over storefronts and has one kind of store: a shop. The `ngo` and `events` verticals add a
`commerce` branch to the nav, Overview, checklist, Reach listing, seeded pages and templates, and nobody uses
them: the only two NGO sites were made by hand for testing, and there is no way for a merchant to create one.
Removing them first means the Reach dashboard (`2026-12-07-reach-dashboard-design.md`) is built without
branches that are about to be deleted.

## Goals

- `shop` is the only vertical. No code path branches on vertical or `commerce`.
- The two NGO sites and their data are gone, and no new non-shop store can be created.

## Non-goals and anti-goals

- Not touched: orgs (both sites are in `spiritb`, which keeps its other 6 stores), the 50 shops, both
  mobile apps (neither references NGO).
- The `@mcloud/verticals` package stays: it still owns default pages, sections and the nav model.
- Failure even if it works: any shop's data, pages or orders changed; a migration that deletes by anything
  looser than these two slugs.

## Data (checked 2026-12-07, read-only)

| Site | Slug | Orders | Custom domain |
|---|---|---|---|
| Spiritbulb Foundation | `spiritbulb-foundation` | 1 | none |
| Kisumu Feminists Society | `kfs` | 0 | none |

No `events` stores. 50 `shop` stores.

## Design

**Database** (one dated file in `migrations/`, applied with `npm run db:migrate`):
- Delete the two stores by slug, guarded by `type = 'ngo'`, with every row that references them (pages,
  orders and their items/payments, campaigns, members, themes, analytics, uploads metadata). Follow the
  foreign keys from `stores`; delete children explicitly where they do not cascade.
- Drop tables and functions used only for donations/campaigns, after a repo-wide grep and a check of
  `pg_depend` show nothing else uses them.
- `stores.type`: add `check (type = 'shop')` and default `'shop'`. Keep the column (dropping it is churn for
  no gain now).
- Regenerate `database.types.ts`.
- Uploaded files under the two stores' ids in storage: list and remove them (they are store content).

**Code**:
- `@mcloud/verticals`: remove `ngo`, `events` and the `commerce` flag; `VerticalId` is `'shop'`.
  `sectionsFor` returns the shop groups.
- Remove every branch on `commerce`/`type === 'ngo'`/`isDonation` across apps and packages: nav, Overview,
  setup checklist, donations and campaigns settings pages, the donate flow (`DonateIsland`, donate logic),
  `canListOnReach`, `newStoreRow`, seeded pages, store creation (`/start`) if it offers a type.
- Liquid: delete NGO-only sections (`programs`, `impact`, `campaigns`, `mission`, and any other only NGO
  pages use; verify each with a grep) and run `npm run gen:manifest -w @mcloud/liquid`.
- Tests that cover NGO behaviour are deleted with it; tests that pin "shop" behaviour stay.

**Words**: AGENTS.md ("Kenyan merchants and NGOs"), `docs/*`, marketing copy, and the web docs guide
"collect donations online for your NGO" (removed; its URL 404s, or redirects to the shop guide if linked
from outside, builder's call).

## Done when

- `npx turbo run typecheck lint test --concurrency=1` and `NODE_ENV=production npx turbo run build --concurrency=1` pass.
- A repo-wide grep for `ngo`, `donation`, `campaign`, `commerce` finds nothing NGO-related.
- `/store/spiritbulb-foundation` and `/store/kfs` return 404; the migration is recorded in `ops.schema_migrations`.
