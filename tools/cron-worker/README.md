# cron-worker

A Cloudflare Worker that calls the platform's background jobs on a schedule. It holds no logic: each job
is a `// @route-kind: cron` route in `apps/web` that does the work and is safe to run again. Vercel's plan
allows only daily crons and GitHub's scheduled workflows start late or not at all, so the schedule lives
here (Workers Free allows cron triggers down to one minute).

One trigger fires every 5 minutes; each job runs on the ticks its interval matches (`src/schedule-logic.ts`):

| Job | Route | Every |
| --- | --- | --- |
| `reconcile` | `POST /api/cron/servers/reconcile` | 5 min |
| `bill` | `POST /api/cron/servers/bill` | 10 min |

Each environment calls only its own deployment (`PLATFORM_ORIGIN`), and each deployment acts only on its
own server backend, so staging and production never touch each other's servers although they share the
database. `JOBS` in `wrangler.jsonc` lists the jobs an environment runs. A failed call is logged and
marks the tick failed in the Cloudflare dashboard; the next tick is the retry.

## Deploy

The Worker sends `Authorization: Bearer <SERVERS_CRON_SECRET>`; the deployment must have the same value.

```sh
cd tools/cron-worker
npx wrangler secret put SERVERS_CRON_SECRET --env staging   # paste the staging deployment's value
npm run deploy:staging
```

Production: only once `/api/cron/servers/*` is on `main` and deployed, set `SERVERS_CRON_SECRET` in
Vercel (Production), then the same two commands with `--env production`.

Watch a run: `npx wrangler tail --env staging`, or the Worker's Cron Events in the dashboard.

## Adding a job

Add a cron route in `apps/web` (bearer check with `bearerMatches` from `lib/cron-auth.ts`, safe to run
twice), add it to `JOBS` in `src/schedule-logic.ts` with its interval, list its name in `JOBS` for each
environment in `wrangler.jsonc`, and deploy.
