-- Colour schemes for storefronts (docs/superpowers/specs/2026-12-08-storefront-colour-schemes-design.md).
--
-- store_themes.colors holds the store's palette, its colour schemes and which scheme the page,
-- header and footer wear: the ColorSystem shape in apps/storefront/lib/color-logic.ts, validated by
-- parseColorSystem before every write and every render. Null means the store has not saved colours
-- since schemes shipped; it renders from its old columns, converted on read.
--
-- The old colour columns (primary_color ... dark_secondary_color) are frozen from this release:
-- nothing writes them, and they are read only to convert stores whose colors is null.
alter table public.store_themes add column if not exists colors jsonb;

comment on column public.store_themes.colors is
  'Palette, colour schemes and page/header/footer scheme ids (ColorSystem, apps/storefront/lib/color-logic.ts). Null: convert the frozen legacy colour columns.';
