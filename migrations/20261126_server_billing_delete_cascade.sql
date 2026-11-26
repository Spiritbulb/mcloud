-- Deleting a billed server failed halfway: server_billing.server_id referenced servers(id) with
-- ON DELETE NO ACTION, so after the server was deleted at UpCloud, removeServerRecord() could not
-- delete its servers row. The row stayed (state 'started') with its billing row, so bill-servers
-- could keep charging for a server that no longer existed. No billed server had been deleted yet
-- (2026-11-26).
--
-- server_billing only holds billing state for a live server, so it goes with the server. Past
-- charges are kept: wallet_ledger_entries.server_id is already ON DELETE SET NULL.

alter table public.server_billing
  drop constraint server_billing_server_id_fkey,
  add constraint server_billing_server_id_fkey
    foreign key (server_id) references public.servers(id) on delete cascade;
