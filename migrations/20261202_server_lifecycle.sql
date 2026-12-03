-- Server lifecycle (docs/superpowers/specs/2026-12-02-server-agent-go-and-reliability-design.md).
--
-- Staging and production share this database but talk to different "UpCloud"s (real UpCloud vs the
-- reverb stand-in), so every row says which one it lives on (`backend`) and each deployment only
-- ever acts on its own rows.
--
-- `lifecycle` is ours (creating, active, deleting, gone); `state` keeps mirroring UpCloud, so the
-- deployed bill-servers function (which bills state = 'started') and main's code keep working.
--
-- Additive and backward compatible on purpose: production runs main's code against this database.
-- upcloud_uuid becomes nullable so a row can be written before the VM exists (the intent row);
-- main's code always sets it. The unique constraint still holds for non-null values.

alter table public.servers
  add column if not exists backend text not null default 'upcloud',
  add column if not exists lifecycle text not null default 'active',
  add column if not exists lifecycle_error text,
  add column if not exists deleting_since timestamptz,
  add column if not exists agent_last_seen_at timestamptz;

alter table public.servers
  drop constraint if exists servers_backend_check,
  add constraint servers_backend_check check (backend in ('upcloud', 'reverb')),
  drop constraint if exists servers_lifecycle_check,
  add constraint servers_lifecycle_check check (lifecycle in ('creating', 'active', 'deleting', 'gone'));

alter table public.servers alter column upcloud_uuid drop not null;

-- Who minted an enrolment token from the panel (Reinstall agent). Null for the token minted when the
-- server was created.
alter table public.server_agent_enrolments
  add column if not exists created_by text;
