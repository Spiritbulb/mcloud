-- Shopper accounts: one record per Reach identity that has accepted the shopper terms.
--
-- A shopper signs in with Google or an emailed code (the shopper WorkOS environment). Before they can
-- use their account in any store (checkout, account page, wishlist, reviews, order detail) they accept
-- Spiritbulb's terms of service and allow Reach to create and manage their account across the
-- marketplace, once. getStoreCustomer() in apps/storefront refuses a session whose identity has no row
-- for the current terms version. user_id is the WorkOS user id, the same on the platform host and on
-- custom domains. A new terms version replaces the row when the shopper accepts again. store_id is
-- where they accepted (kept if the store is deleted, as null).
--
-- Written and read only by apps/storefront/lib/shopper-terms.ts (service role). Idempotent.

create table if not exists public.shopper_terms_acceptances (
  user_id text primary key,
  email text not null,
  terms_version text not null,
  store_id uuid references public.stores(id) on delete set null,
  accepted_at timestamptz not null default now()
);

-- No policies: anon and authenticated can neither read nor write. Only the service role touches it.
alter table public.shopper_terms_acceptances enable row level security;

comment on table public.shopper_terms_acceptances is
  'Reach shopper identities (WorkOS user id) that accepted the shopper terms, and which version. Service role only (RLS on, no policies).';
