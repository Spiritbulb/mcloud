-- Pages the merchant keeps out of the menu (drafts, campaign pages). The Editor's Pages tab
-- sets it; getNavPages (apps/storefront/lib/pages.ts) reads it.
-- Default true keeps every existing published page in the nav, so no live site changes.
alter table public.pages add column if not exists show_in_nav boolean not null default true;
