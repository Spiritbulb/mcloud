# Editor: pages, templates and a guided editor

Date: 2026-12-20. Status: approved direction; step 1 (Pages) designed in detail here.

## Why

The storefront and its Editor are meant to become a main source of revenue. A merchant who signs up should get a
convincing site in minutes, and the paid plans should look worth paying for. Today the Editor edits one page (Home)
as a plain list of section names, and "Add section" is a text list. It works but does not guide anyone.

## The direction (agreed order)

1. **Pages in the Editor** (this document). Several pages per site, made from page templates, with control over
   which appear in the menu.
2. **A visual "Add section" picker.** Thumbnails grouped by purpose: *Sell* (products, collections, promo),
   *Tell your story* (story, columns, video, gallery), *Build trust* (testimonials, logos, FAQ), *Get in touch*
   (contact, location, signup). Plan badges on the cards.
3. **A section list with context.** Each row shows its heading and a content cue ("3 slides", "8 products"); a new
   section opens with hints rather than empty fields.
4. **Menu and footer.** Step 1 covers which pages are in the menu and their order; footer links come here.
5. **Whole-site starter templates** chosen at signup: layout, colours, pages and sample content per kind of
   business. The first one is modelled on Weird Candy (the `spiritb` test store: Studio layout, dark): its layout,
   colours and section structure, with sample products and copy, never the store's own content.

Steps 2 to 5 each get their own design before they are built.

## Prior art

- Shopify: a page selector in the theme editor's top bar switches between templates; pages are created in the admin
  and assigned a template.
- Squarespace 7.1: one Pages panel with "Main navigation" and "Not linked"; dragging a page between them puts it in
  or out of the menu; new pages start from a layout or blank.

We follow Squarespace: pages and their menu placement are managed in one place, inside the Editor.

## Step 1: Pages

### What exists

- `pages` rows: `store_id`, `slug` (unique per store), `title`, `position`, `is_published`, `sections`. Home is
  `slug = ''`.
- `/store/[slug]/p/[pageSlug]` renders any published page's sections with the same Liquid pipeline as Home. Its
  cache inherits the store tag through the layout, so `revalidateStore(slug)` already clears it.
- The nav lists every published non-home page in `position` order (`getNavPages`).
- The Editor loads and saves only `slug = ''`; the preview route (`-preview`) renders only Home.
- New stores are seeded with Home only.

### What the merchant sees

The Editor rail gets a third tab, **Pages**, beside Sections and Theme.

```
Pages                         [+ Add page]
IN THE MENU
  ⠿ Home                       (always first, fixed)
  ⠿ About
  ⠿ Contact
NOT IN THE MENU
  ⠿ Eid sale                   Draft
```

- Clicking a page makes it the **current page**: the Sections tab and the preview switch to it. The Sections tab's
  header names the current page ("Home ▾"), and that header is a quick switcher too.
- Dragging within "In the menu" sets menu order; dragging between the groups adds or removes a page from the menu.
  Home cannot move or leave the menu.
- Each page row has a menu: Rename, Change address, Duplicate, Publish / Unpublish, Delete (with confirm; not Home).
- **Add page** opens a dialog of page templates: Blank, About, Contact, FAQ, Landing page (a promotion: promo banner,
  featured products, signup). Then a title field; the address is derived from the title and editable.
- A **draft** (unpublished) page is editable and previewable but not reachable on the live site and not in the nav.
- Plan limits (below) show as a plan badge on Add page when the store is at its limit, as paid sections do.

### Plan limits

Count includes Home.

| Plan  | Pages        |
|-------|--------------|
| Free  | 3 (Home + 2) |
| Hobby | 10           |
| Pro   | Unlimited    |

Add `pages` to `PlanLimits` in `packages/merchant/src/plans.ts`. As with sections, only **new** pages above the plan
are refused: a store that downgrades keeps and can edit every page it has, but cannot add more until it is under
the limit. Duplicate counts as adding. Pricing copy that reads `plans.ts` picks the limit up.

### Data

One migration (`migrations/2026MMDD_pages_in_nav.sql`): `alter table public.pages add column show_in_nav boolean not
null default true`. The default keeps every existing published page in the menu, so no live site changes.
`getNavPages` filters on `show_in_nav` as well as `is_published`. Regenerate or hand-splice `database.types.ts`
(the typegen output currently drifts; splice by hand).

Slug rules (pure, tested): lowercase letters, digits and hyphens, 1 to 60 chars, unique per store, never `''` for a
non-home page. The `/p/` prefix means no collision with product slugs or fixed routes.

### Editor model

The Editor's document grows from one page's `sections` to **all of the store's pages**:
`pages: { id, slug, title, position, isPublished, showInNav, sections }[]` plus a `current` page id that is view
state, not document. Theme, colours and settings stay as they are. One undo history covers everything, including page
adds, renames, moves and deletes. Switching pages never needs a save. Save writes every changed page, then the theme
and settings, as today; plan checks run before any write (as `checkSectionsPlan` does now).

A new page gets a temporary client id until its first save; Save inserts it and the reducer swaps in the real id.

### Server actions (storefront, `settings/actions.ts` or a new `lib/admin/page-actions.ts`)

Every action: session, `requireStoreAccess`, `canManage`, scoped by `store_id`, `revalidateStore` after a write.

- `savePages(slug, changes)`: create, update (title, slug, position, published, in-menu, sections) and delete in one
  call. Validates section types against the registry (existing `validateSectionTypes`), slug rules, the page limit
  and paid sections (`newOverPlan`). Refuses deleting or re-slugging Home.
- The existing `updatePageSections` keeps working for Home until the Editor switches over, then is removed.

### Preview

`-preview` takes a `page` param (a page slug, `''` for Home) and the draft sections for that page, so unsaved and
draft pages preview exactly as they would render. Custom pages currently render with no products
(`/p/[pageSlug]` passes `products: []`), so a Featured or All products section on a custom page is empty. Fix this
in step 1: custom pages load the same product and collection data as Home when they contain a section that uses it.

### Page templates

Pure data in `packages/verticals` beside the shop vertical's `defaultPages`: an id, a name, a one-line description
and a seeded section list with real-looking copy (sections already have seed content, `section-seeds.ts`). Blank is
a single Story section so a new page is never empty.

### Not in step 1

Per-page SEO fields (roadmap X10), footer links, the visual section picker, store-wide starter templates, themed
product, cart and checkout pages (roadmap L4).

## Constraints

- Public store pages stay cached (ISR): nothing new under `store/[slug]` may read cookies, headers or search params
  outside `-preview` (`public-cache.test.ts`).
- Pure logic in `*-logic.ts` / `*-ops.ts` with sibling tests (slug rules, page ops, plan limit, editor reducer).
- The schema change starts as a file in `migrations/`.
- No new browser database access; all through server actions.

## Approaches considered

- **Pages inside the Editor, Squarespace-style (chosen).** One place for pages, their content and their menu
  placement; the preview follows. Most work in the Editor's state model, but it is what makes the Editor feel like
  a site builder.
- **A separate Pages settings screen, Editor opens one page at a time (Shopify-style).** Less change to the Editor
  state, but splits one job across two screens and needs a save before switching pages.
- **Only a page dropdown in the Editor, menu left automatic.** Cheapest, but every new page lands in the menu,
  including drafts and campaign pages, and step 4 then reworks it.

### Hero and gallery stay store-wide (decided 2026-12-20)

Hero slides and gallery photos live in `stores.settings` (`heroSlides`, `galleryPhotos`), not in a page's sections,
so a Hero or Gallery shows the same content on every page. Step 1 keeps it that way: the Editor labels both sections
"Same on every page" (in the section panel and the add-section list), and the Landing page template opens with a
Promo banner, which has its own image and copy per section, instead of a Hero. Per-page slides are a later change if
merchants ask for them.

## Calls made after review (designer's calls, not discussed)

- **Home in the menu** is a fixed row in the Editor only. The live nav keeps leaving Home out (the logo links
  there); no live menu changes.
- **A new page starts as a draft** and out of the menu. The page row and the Sections header show a Publish button;
  publishing puts it in the menu by default. Saving never publishes a page by itself.
- **Drafts count toward the page limit.** Every page row counts, so the limit cannot be dodged by keeping pages
  unpublished.
- **Changing a published page's address** warns that links already shared to the old address will stop working.
  No redirects in step 1; old-address redirects can come later if merchants need them.

## Left to the builder

Component structure, the exact dialog layout, drag implementation (reuse the section list's), how the reducer
represents page ops, and the seeded copy for each page template.
