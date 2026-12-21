# Moving the platform database from Supabase to Neon

Decided 2026-12-20: the platform database (web, storefront, Reach) leaves Supabase for Neon. It is the next
piece of work after the current storefront changes. `apps/nuru` already runs on Neon
(`@neondatabase/serverless`, `apps/nuru/lib/db.ts`), so it is the working example.

This page lists everything that ties the platform to Supabase, so the move is a checklist, not a hunt.
Nothing here is done yet. Until it is, **don't add new Supabase-only dependencies** (Vault, Edge Functions,
Supabase Auth, Storage, Realtime): build new work on plain Postgres and route handlers.

## What ties us to Supabase today

| Coupling | Where | On Neon |
|---|---|---|
| Every query goes through `supabase-js` (PostgREST), service-role on the server | `packages/db/src/server.ts` (`createClient`, `createPublicClient`); about 150 files call one of them | Neon has no PostgREST by default. Either rewrite queries to SQL (as nuru does), or evaluate Neon's PostgREST-compatible Data API as a stepping stone. **Decide this first**: it sizes the whole move. |
| Public store pages read with the anon key | `createPublicClient()` (ISR pages, `docs/caching.md`) | Becomes a server-only, read-only connection. The `public-cache.test.ts` rule (no cookies or headers on store pages) still applies. |
| 18 Postgres functions called with `.rpc()` | e.g. `get_store_analytics`, `purchase_store_plan`, `adjust_org_wallet`, `reach_settle_payment`; definitions in `migrations/` | Plain SQL/plpgsql, so they move as they are. Callers change from `.rpc()` to `select fn(...)`. Compare `pg_get_functiondef` against the latest migration first (see AGENTS.md on drift). |
| Grants to Supabase roles | `anon`, `authenticated`, `service_role` across `migrations/` (about 40 grant/revoke lines), 2 files use `auth.uid()`/`auth.jwt()` | These roles don't exist on Neon. Replace them with our own roles (for example one app role, one read-only role for public pages). |
| Vault secrets | `vault.decrypted_secrets`: the UpCloud key (`get_upcloud_api_key()`) and the `bill-servers` cron token (`migrations/20261023c_bill_servers_token_check.sql`) | Move both to the app's environment variables. That also closes CLEANUP §3.9 (UpCloud key in two places). |
| Edge Function `bill-servers` (Deno) | `supabase/functions/bill-servers` | **Port done, not switched over:** `apps/web/app/api/cron/servers/bill` (`lib/server-billing.ts`) bills only its own deployment's backend. Called every 10 minutes by the cron Worker (`tools/cron-worker`). Switch-over: deploy the Worker with the deployment's `SERVERS_CRON_SECRET`, then apply `migrations/20261222b_retire_bill_servers_job.sql`. Never run both: the deployed function (version 7) does not claim windows, so together they can charge the same hours twice. Then delete `supabase/functions/bill-servers` and the Vault cron token. |
| `pg_cron` job `expire-store-subscriptions` (hourly) | `migrations/20261105_expire_store_subscriptions.sql` | Check `pg_cron` support on the Neon plan; otherwise a cron route that calls `expire_store_subscriptions()`, scheduled by the cron Worker. |
| Supabase Auth for Reach shoppers | `packages/db/src/customer-token.ts`, `requireReachShopper`, `~/reach/src/lib/shopper-auth.ts`, the `customer-confirm-signup` email template in `supabase/templates` | Finish CLEANUP §2.9b (Reach shoppers to the WorkOS shopper environment) **before** the move; then this goes away. |
| Browser client (Auth only) | `packages/db/src/client.ts`, pinned by `browser-db.test.ts` in each app | Deleted once Reach shoppers are on WorkOS. |
| Generated types | `packages/db/src/database.types.ts` via `npm run sb-typegen -w @mcloud/web` (Supabase CLI) | Replace with types from the new query layer. |
| Environment | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_OR_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (web, storefront, staging on Dokploy); `DATABASE_URL` for `npm run db:migrate` | One `DATABASE_URL` per app (pooled), set in Vercel and Dokploy. Remove the Supabase variables and `turbo.json` entries at the end. |

Not tied to Supabase: uploads (Backblaze B2), identity (WorkOS), the migration runner (`scripts/migrate.mjs` speaks
plain Postgres through `DATABASE_URL`, and `ops.schema_migrations` moves with the data).

## Order of work

1. Choose the query layer (SQL client vs Data API) and try it on one route.
2. Finish Reach shoppers on WorkOS (CLEANUP §2.9b), so Supabase Auth is no longer needed.
3. Move the Vault secrets to env vars; turn the hourly expiry into a cron route on the cron Worker (`tools/cron-worker`) like billing (no Vercel Cron: the plan allows only daily runs).
4. Create the Neon project; restore a `pg_dump` of the Supabase database; replace the Supabase roles and grants.
5. Switch the data layer over, app by app, behind `DATABASE_URL`; run the full test suite and a live checkout.
6. Cut over during a quiet hour: freeze writes, final dump and restore, switch env vars, redeploy.
7. Remove `@supabase/*`, the Supabase env vars, `supabase/`, `sb-typegen`, and update `AGENTS.md`, `architecture.md`
   and `environment.md`.

Worth doing with the new query layer: storefront checkout (`apps/storefront/lib/orders.ts` and the stock check in
`api/store/[slug]/checkout`) creates the order and then its lines in separate requests, after reading the stock held
by other orders. Make it one transaction (a SQL function or a client transaction) that locks the tracked products,
so two simultaneous checkouts cannot both take the last item and a failed line insert leaves nothing behind.
