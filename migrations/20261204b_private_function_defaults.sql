-- New functions are private by default, for real this time.
--
-- 20261012 ran `alter default privileges in schema public revoke execute on functions from public, ...`.
-- That revokes the schema-level defaults for anon and authenticated, but PUBLIC's EXECUTE comes from
-- Postgres's global default, which a per-schema statement cannot remove. So every new function was
-- still executable by anon through PUBLIC unless its migration revoked it by hand (they all have,
-- so nothing is exposed today). This removes the global default for the role that runs migrations.
-- service_role keeps its own schema-level default grant, so the app is unaffected.

alter default privileges for role postgres revoke execute on functions from public;

-- Prove it inside this transaction: a fresh function must not be callable by anon or authenticated,
-- and must stay callable by service_role. Anything else rolls the migration back.
do $$
begin
  create function public._probe_default_privileges() returns int language sql as 'select 1';
  if has_function_privilege('anon', 'public._probe_default_privileges()', 'execute')
     or has_function_privilege('authenticated', 'public._probe_default_privileges()', 'execute') then
    raise exception 'new functions are still executable by anon/authenticated';
  end if;
  if not has_function_privilege('service_role', 'public._probe_default_privileges()', 'execute') then
    raise exception 'new functions are no longer executable by service_role';
  end if;
  drop function public._probe_default_privileges();
end $$;
