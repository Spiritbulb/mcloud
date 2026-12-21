-- The bill-servers Edge Function is gone: billing is the web route /api/cron/servers/bill, called by the
-- cron Worker with SERVERS_CRON_SECRET (20261222b retired its pg_cron job). Its caller check and the
-- Vault token it compared against have no other user.
drop function if exists public.check_bill_servers_token(text);
delete from vault.secrets where name = 'bill_servers_cron_token';
