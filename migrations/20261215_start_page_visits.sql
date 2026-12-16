-- First time each signed-in person opened the start page (SPI-82: sign-up to first sale funnel).
--
-- Step 1 of the admin Store funnel (/admin/funnel, apps/web/app/admin/funnel). Everyone who signs
-- in without a store lands on the storefront's /start, so this is "opened the start page", the top
-- of the funnel; the later steps (store created, product, payments, visitor, order, paid plan) are
-- read from the tables that already hold them.
--
-- One row per user, written once by apps/storefront/app/(marketing)/start/page.tsx (service role,
-- insert that ignores a repeat visit) and read only by the admin funnel page. No personal data
-- beyond the user id the rest of the schema already keys on.
--
-- Until this is applied, the start page skips the write and the funnel shows step 1 as not
-- tracked yet; nothing breaks. Idempotent.
create table if not exists public.start_page_visits (
  user_id text primary key,
  first_seen_at timestamptz not null default now()
);

create index if not exists start_page_visits_first_seen_idx on public.start_page_visits (first_seen_at desc);

-- No policies: anon and authenticated can neither read nor write. Only the service role touches it.
alter table public.start_page_visits enable row level security;

comment on table public.start_page_visits is
  'First time each user opened the storefront start page (/start), for the admin store funnel. Service role only (RLS on, no policies).';
