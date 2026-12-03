-- Server panel agent enrolment (slice 1). A new server's agent presents a one-time token; the
-- platform stores only the token's SHA-256 (server_agent_enrolments) and, on a match, saves the
-- agent's certificate on the server row. The token is consumed and the certificate saved in one
-- statement, so one cannot happen without the other.
--
-- Only the service role calls enrol_server_agent (the /api/agent/enrol route); RLS is on with no
-- policies, and execute is revoked from the public roles.

alter table public.servers
  add column if not exists agent_cert_pem     text,
  add column if not exists agent_enrolled_at  timestamptz,
  add column if not exists agent_version      text;

create table if not exists public.server_agent_enrolments (
  id         uuid primary key default gen_random_uuid(),
  server_id  uuid not null references public.servers(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at    timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists server_agent_enrolments_server on public.server_agent_enrolments (server_id);

alter table public.server_agent_enrolments enable row level security;

-- Returns the server's upcloud_uuid, or null when the token is unknown, used or expired.
create or replace function public.enrol_server_agent(p_token_hash text, p_cert_pem text, p_version text)
 returns text
 language sql
 security definer
 set search_path to 'public'
as $function$
  with used as (
    update server_agent_enrolments
       set used_at = now()
     where token_hash = p_token_hash
       and used_at is null
       and expires_at > now()
    returning server_id
  )
  update servers s
     set agent_cert_pem = p_cert_pem,
         agent_enrolled_at = now(),
         agent_version = p_version
    from used
   where s.id = used.server_id
  returning s.upcloud_uuid;
$function$;

revoke execute on function public.enrol_server_agent(text, text, text) from public, anon, authenticated;
grant execute on function public.enrol_server_agent(text, text, text) to service_role;
