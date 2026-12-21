# Editor: full screen, one panel, drawn previews

Date: 2026-12-21. Branch: `editor-pages` (finishes roadmap step 1 before merge; pulls step 2's picker forward).
Builds on `2026-12-20-editor-pages-design.md`.

## Why

Pages work, but the user won't merge the Editor as it looks. Clicked through on dev with Weird Candy (spiritb), the problems were:

- The preview is squeezed. The Reach sidebar, the preview and the settings panel share the width, and the store page runs
  to the edges of a grey area instead of reading as a page on a canvas.
- Two page pickers: the top-bar dropdown and the Pages tab do the same thing.
- The Pages tab looks unfinished. Home has no card or handle, so it doesn't line up with Contact, and an empty "Not in
  the menu" box plus two paragraphs of hints fill the panel.
- The Sections list has no hierarchy: about 12 rows of equal weight, subtitles that repeat the label ("Order on
  WhatsApp / Order on WhatsApp"), and "Add section" below the fold.
- Every choice is a name. Merchants don't know what "Collage", "Strip" or "Shop the look" look like. The user's words:
  "the panel to choose things should have a representation of how it looks since people wouldn't know".

Success: a merchant opens the Editor and sees mostly their site; they can find, add and change a section without
guessing what a name means; it looks like a product people pay for.

## Goals

1. The Editor takes over the whole window (no Reach sidebar or phone tab bar).
2. One page picker, in the top bar.
3. One left panel, which shows either the current page's sections or one section's settings.
4. The preview is a framed page centred on a canvas.
5. Drawn sketches wherever the merchant chooses something: the Add section picker, the page templates in Add page, and
   each section's **Layout** choice.

## Non-goals

- Menu and footer editing (roadmap step 4). The Header row opens only the page order the Pages tab offers today.
- Starter templates (step 5). Section-list context cues beyond tidying subtitles (step 3).
- Changes to saving, validation, undo, plan limits or the preview bridge. This is a layout and presentation change.
- Live or screenshot previews (considered below and rejected).

## Anti-goals

- A slow picker. It must open instantly on a mid-range Android phone on a poor connection.
- Losing anything the Editor does today: undo/redo, the unsaved-changes guard, plan badges and errors, the ＋ add
  buttons in the preview, hide/duplicate/delete, the mobile Edit/Preview switch, keyboard and screen-reader access.
- Weakening access. The Editor stays under `settings/layout.tsx`, which renders it only for people who can access the
  store (`settings-access.test.ts`).

## Approaches considered (for the previews)

1. **Drawn sketches (picked by the user).** Small inline SVG drawings per section type, per layout option and per page
   template, drawn in the store's colours. Instant, no network, versioned with the code that renders the sections. It's a
   sketch, not the real thing, and there are about 60 to draw.
2. **Live mini-previews:** render each section with sample content in the store's theme in a scaled iframe. Most
   accurate, but one iframe per card is slow on phones, and every section needs sample content. Rejected for speed.
3. **Screenshots** of a demo store. They look polished but show the demo's look, not the merchant's, and go stale
   whenever a theme changes. Rejected.

Alongside 1: picking a section already inserts it and selects it (today's behaviour, kept), so the merchant sees the
real thing in the preview straight away, and undo removes it.

## The design

### Full screen

`SettingsShell` renders the Editor without `AppShell` (no sidebar, no context switcher, no tab bar). The page is still
a child of `settings/layout.tsx`, so the access gate is unchanged. `BARE_TABS` already marks `editor`; this adds a
full-screen mode for it. The Editor's own top bar gains a back arrow at the far left that returns to the Store page
(`settingsPath(org, store, 'store')`; `backLinkFor` returns null for the editor). It goes through the existing
unsaved-changes guard.

### Top bar (left to right)

```
[←] [wc] Weird Candy · [⌂ Home ▾]        [🖥 ▭ ▯]        [↶ ↷]  Saved   [View site] [Theme] [Save]
```

- **Back**, then the store's icon and name (small, not a switcher).
- **Page picker**, a button that opens a popover (not a native `<select>`):
  - Each page as a row: icon, title, address (`/p/contact`), a "Draft" tag when unpublished, a "Not in menu" tag
    when hidden from the menu. Clicking a row opens that page.
  - A ⋯ on each row with exactly the actions the Pages tab's `PageMenu` has today, moved as they are: Rename, Change
    address (with its warning when the page is live), Duplicate, Publish / Unpublish, Show in menu / Hide from menu,
    Delete. Home's ⋯ offers Rename only, as today. The rename/address dialog moves with it.
  - At the bottom: **＋ Add page** (opens Add page), and the plan line when the store is at its page limit.
- **Device toggle** (desktop / tablet / phone), unchanged.
- **Undo / redo**, the save status, **View site**, **Theme**, **Save**, as today. On phones, the Edit/Preview switch
  stays and the less-used buttons go into a ⋯ menu.

### Left panel (one panel, about 320px wide)

The Pages / Sections / Theme tabs go away. The panel moves from the right to the left, as in Shopify and Squarespace,
so it reads top to bottom with the page. It has three views:

**1. Page view (default):** the current page's sections.

```
 HEADER
 ┌──────────────────────────────────┐
 │ ▤  Header · menu                 │   → Menu view
 └──────────────────────────────────┘
 SECTIONS
 ⋮⋮ ▶  Video          from jellys to fibres
 ⋮⋮ ★  Featured products
 ⋮⋮ ✓  Logos          made with love by
 …
 [ ＋ Add section ]
```

- Section rows as today (drag handle, icon, label, heading underneath, hide/duplicate/delete on hover), with the
  subtitle left out when it equals the label. The row for the section selected in the preview is highlighted.
- **Add section** sits directly under the last row, not after help text. The ＋ buttons in the preview still work.
- The help paragraph goes. Hints move into empty states and tooltips.

**2. Section view:** opened by clicking a row or a section in the preview. Unchanged, except that **Layout** fields
become sketch tiles (below).

**3. Menu view:** opened from the Header row. The "In the menu" list, drag to reorder, with each page's ⋯ actions, and
"Not in the menu" underneath only when something is in it (no empty box). While a page is being dragged, that area
shows as a drop target even when empty, so dragging a page out of the menu keeps working (Claude's call). It's the
Pages tab's ordering, relocated.
Home stays first and fixed, styled as a row like the others (with a lock icon in place of the handle), so the rows line up.

**Theme** (layout, presets, colours, fonts) opens from the top-bar button, in the same left panel with a back arrow.
Its content is unchanged.

### Preview canvas

The preview iframe sits centred on a soft canvas (`bg-muted`) with about 24px padding on desktop, rounded corners and a
light shadow, so it reads as a page. Tablet and phone widths are centred on the same canvas. The selected section keeps
its outline in the preview. The toast and the empty state stay as they are.

### Drawn sketches

A single module, for example `editor/sketches.tsx`, exports:

- `SECTION_SKETCHES: Record<SectionType, ReactNode>`: one drawing per section type (17).
- `LAYOUT_SKETCHES: Record<SectionType, Record<string, ReactNode>>`: one per `layout` option (the hero's 9 plus the
  others' layout fields, about 40).
- A page-template sketch built by stacking the sketches of the template's sections, so templates need no drawings of their own.

Drawing rules:

- One drawing per section type and per layout option, the same for every store layout (Classic, Classic 2, Studio,
  Soft). The user decided this: a sketch shows the arrangement; the preview shows the exact look once picked.

- `viewBox="0 0 64 40"` (16:10), simple rectangles and circles, like `THEME_THUMBS`.
- Colours come from CSS variables set on the sketch's container, taken from the store's first colour scheme:
  `--sk-bg` (background), `--sk-fg` (text and blocks, at varying opacity), `--sk-accent` (buttons and highlights).
  A dark store such as Weird Candy gets dark sketches. Without a scheme they fall back to the Editor's own tokens.
- Purely decorative: `aria-hidden`. The label beside each sketch is the accessible name.
- A test checks there is a sketch for every `SectionType` and every `layout` option in `SECTION_REGISTRY`, so a
  new section or layout can't ship without one. A missing one falls back to a generic sketch at runtime.

### Add section picker

The dialog becomes a wide picker (about 720px; full screen on phones):

- A search box at the top.
- Groups by purpose: **Sell** (featured, all products, collections, shop the look, promo), **Tell your story**
  (hero, story, columns, video, gallery), **Build trust** (testimonials, logos, FAQ), **Get in touch** (contact,
  location, signup, services). The exact assignment of the 17 types is left to the builder.
- Each choice is a card: the sketch on top, the label, a one-line description, and the plan badge when it is above the
  store's plan (as today).
- Picking inserts it where the merchant asked (the ＋ position or the end), selects it and closes the picker.

### Add page templates

Each template card in Add page shows its stacked sketch above the name and the list of sections. The title field and
the address preview are unchanged.

### Layout fields

A `select` field whose id is `layout` renders as a grid of sketch tiles (two per row in the panel): sketch plus label,
the current one ringed, and plan-gated options showing their plan badge (picking one behaves as the select does today).
It is a radio group for keyboard and screen readers. Other selects (columns, card style, height and so on) stay as
dropdowns.

## Constraints

- Match the surrounding files' style (4-space indentation, no semicolons in the editor files).
- Pure logic, such as grouping and searching the picker and choosing a sketch with its fallback, goes in a `*-logic.ts`
  file with a sibling test, per `AGENTS.md`.
- Colours via tokens; `reach-theme.css` already themes the dashboard and the Editor inherits it.
- No new dependencies. The popover and dialog use what `@mcloud/ui` already has, or `<dialog>` as the current dialogs do.

## Left to the builder

- Exact sizes, spacing and the drawings themselves, following the rules above.
- Which purpose group each section type falls in.
- Whether the page picker popover is a Radix popover from `@mcloud/ui` or a hand-rolled one.
- How the phone layout fits the top bar (the ⋯ overflow is the intent).
- Splitting `editor-client.tsx` (about 1,000 lines) into a few files while moving things around is welcome.

## Calls Claude made (for the user to check)

- The panel moves from the right side to the left.
- Theme becomes a top-bar button instead of a tab.
- The Header row opens only the menu order for now; there's no footer row until step 4.
- The Add section picker is grouped by purpose now, which was planned for step 2.
