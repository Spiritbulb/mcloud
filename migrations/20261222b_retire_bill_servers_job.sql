-- Server billing moves from this database's pg_cron job (which called the bill-servers Edge Function) to
-- the web route /api/cron/servers/bill, called every 10 minutes by the cron Worker (tools/cron-worker).
-- Apply only once the Worker runs for the deployment that bills: the two must never run together, since
-- the deployed Edge Function does not claim billing windows and could charge the same hours twice.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'bill-servers-every-10-min') then
    perform cron.unschedule('bill-servers-every-10-min');
  end if;
end
$$;
