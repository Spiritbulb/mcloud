-- The servers list reads its rows from the database instead of asking UpCloud on every visit.
-- public_ipv4: the server's public IPv4, stored when its details are fetched (the list call has no IPs).
-- synced_at: when title, zone, plan, state and IP were last checked against UpCloud. The list page
-- refreshes rows older than a few minutes after it has answered, and the reconcile job keeps the rest current.
alter table public.servers
  add column if not exists public_ipv4 text,
  add column if not exists synced_at timestamptz;
