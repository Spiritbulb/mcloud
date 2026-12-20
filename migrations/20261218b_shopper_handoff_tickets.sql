-- Shopper accounts: hand a Google sign-in from the platform host to a store's custom domain.
--
-- Google always returns to one callback on the platform host (app.mcloud.co.ke). The shopper cookie
-- is host-only, so when the shopper started on a custom domain the callback stores who signed in
-- (WorkOS user id, verified email, the domain's store) here under the sha256 of a random ticket and
-- redirects to that domain's /api/shopper/ticket?t=…, which deletes the row (single use) and sets a
-- session scoped to that one store on its own host. Sign-in on a custom domain starts at its
-- /api/shopper/start, which sets a host-only random cookie; bind_hash is its sha256, and the ticket
-- is redeemed only in the browser holding that cookie. The WorkOS session is never stored here or handed
-- to a custom domain: the merchant controls the domain and could log its cookies. A ticket lives 60
-- seconds, is redeemed only on the host of its return URL and only when made by this platform origin.
-- Expired rows are swept when the next ticket is made.
--
-- Written and read only by apps/storefront/lib/shopper-ticket.ts (service role). Idempotent.
create table if not exists public.shopper_handoff_tickets (
  token_hash text primary key,
  user_id text not null,
  email text not null,
  store_id uuid not null references public.stores(id) on delete cascade,
  return_url text not null,
  origin text not null,
  bind_hash text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists shopper_handoff_tickets_expires_at_idx on public.shopper_handoff_tickets (expires_at);

-- No policies: anon and authenticated can neither read nor write. Only the service role touches it.
alter table public.shopper_handoff_tickets enable row level security;

comment on table public.shopper_handoff_tickets is
  'Single-use 60-second tickets that hand a shopper Google sign-in to a custom domain. Service role only (RLS on, no policies).';
