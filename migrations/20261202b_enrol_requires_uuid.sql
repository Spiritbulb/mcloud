-- enrol_server_agent: consume the token only when the server row already has its UpCloud uuid.
-- A row is written before its VM exists (server lifecycle, 20261202_server_lifecycle.sql). If the
-- uuid was not attached yet (the create request died; the reconciler attaches it within minutes),
-- enrolling used to burn the token, pin the certificate and answer 401 anyway, stranding the agent.
-- Now nothing changes and the agent's retry succeeds once the uuid is attached.
create or replace function public.enrol_server_agent(p_token_hash text, p_cert_pem text, p_version text)
 returns text
 language sql
 security definer
 set search_path to 'public'
as $function$
  with used as (
    update server_agent_enrolments e
       set used_at = now()
     where e.token_hash = p_token_hash
       and e.used_at is null
       and e.expires_at > now()
       and exists (select 1 from servers s where s.id = e.server_id and s.upcloud_uuid is not null)
    returning e.server_id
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
