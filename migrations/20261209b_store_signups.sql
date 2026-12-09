-- Sign-ups from a store's Sign-up section (docs/superpowers/specs/2026-12-08-section-templates-design.md).
--
-- One row per contact a visitor leaves: an email or a WhatsApp number, per store. Written only by
-- the storefront's public route POST /api/store/[slug]/signup (service role, rate limited, the
-- value normalised by apps/storefront/lib/signup-logic.ts), read and deleted only through the
-- merchant's server actions (lib/admin/signup-actions.ts), which check the merchant manages the
-- store. It stands alone: nothing else reads it. Rows stay until the merchant deletes them.
create table if not exists public.store_signups (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  kind text not null check (kind in ('email', 'whatsapp')),
  value text not null check (char_length(value) between 3 and 254),
  created_at timestamptz not null default now(),
  -- The same person signing up twice is one row.
  unique (store_id, kind, value)
);

create index if not exists store_signups_store_created_idx on public.store_signups (store_id, created_at desc);

-- No policies: the anon and authenticated roles can neither read nor write. Only the service role
-- (server code that has checked who is asking) touches this table.
alter table public.store_signups enable row level security;

comment on table public.store_signups is
  'Emails and WhatsApp numbers left in a store''s Sign-up section. Service role only (RLS on, no policies).';
