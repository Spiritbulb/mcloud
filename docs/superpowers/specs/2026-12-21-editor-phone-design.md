# Editor on a phone

Date: 2026-12-21. Branch: `editor-pages`, before merge. Follows `2026-12-21-editor-full-screen-design.md`.

## Why

Merchants mostly edit on phones, and mostly to fix text and photos on pages they already have (the user,
2026-12-21). The full-screen Editor is laid out for a laptop and squeezed onto a phone. On a phone today:

- The panel and the preview take turns behind an Edit/Preview switch.
- Undo and redo are hidden, so a mistake can't be taken back.
- Duplicate and remove on section rows only appear on mouse hover, so they're invisible.
- Reordering needs drag-and-drop (unreliable on touch) or Alt+arrows. The Menu view has nothing else, so
  menu order can't be changed on a phone at all.

Success: someone not technical, on a phone, changes their text and photos and publishes a page without
being shown how.

## Goals and non-goals

- Goal: tapping what you see and changing it is the main path on a phone.
- Goal: every action works by tapping. Nothing depends on hover, drag or a keyboard.
- Non-goal: editing text inline in the preview. Fields stay in the sheet.
- Non-goal: changing the laptop layout. Everything here applies below the `md` breakpoint (768px) only.

## Approaches

1. **Preview first, settings in a bottom sheet (picked).** The page fills the screen. Tapping a section
   opens its settings in a sheet over the lower part, so the merchant still sees what they change. A bottom bar
   holds the other actions within thumb reach.
2. Keep the Edit/Preview switch and just fix the gaps (undo, visible buttons, up/down). Cheaper, but the
   merchant keeps flipping between two screens to see a change. That works against "tap what you see".
3. A wizard per page ("change your heading, now your photo"). Very guided, but rigid, and a whole new surface
   to keep in step with the section registry.

## The design (phones only)

- **The preview is the home screen**, filling the space between the top bar and a bottom bar. The
  Edit/Preview switch goes.
- **First-visit hint:** "Tap anything on your page to change it", a pill above the bottom bar. It goes once
  dismissed or once a section is tapped, and is remembered on the device.
- **Tapping a section** opens its settings in a **bottom sheet** (about 70% of the height, rounded top,
  grab handle, close button). The preview scrolls that section to the top, above the sheet, as it does today.
- **Bottom bar:** Sections (the list, as a sheet), ＋ Add (the full-screen picker), Theme (as a sheet), and the
  main button: **Publish** on a draft page, **Save** otherwise.
- **Top bar:** back, the page picker, undo and redo. Theme and Save move to the bottom bar.
- **The draft strip stays** under the top bar.
- **Section rows** show Move up, Move down, Duplicate and Remove as visible buttons on touch screens.
- **The Menu view** gets Move up and Move down on each page row, on every screen size, so it never depends on
  dragging.

## Calls Claude made

- The breakpoint is `md` (768px). Tablets in landscape get the laptop layout.
- ＋ Add inserts at the end of the page, as the panel's Add section does.
- The hint is remembered in `localStorage` on the device, not on the account.
