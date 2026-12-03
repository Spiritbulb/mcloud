-- Own servers (docs/superpowers/specs/2026-12-03-agent-relay-design.md, "Own servers").
--
-- `kind` says whether a row is an UpCloud machine we create ('cloud') or one the user already runs
-- ('own'). Own rows have no VM, so the reconciler skips them; `backend` keeps its meaning (which
-- deployment owns the row).
--
-- Additive and backward compatible: existing rows and main's code, which never sets it, get 'cloud'.

alter table public.servers
  add column if not exists kind text not null default 'cloud';

alter table public.servers
  drop constraint if exists servers_kind_check,
  add constraint servers_kind_check check (kind in ('cloud', 'own'));
