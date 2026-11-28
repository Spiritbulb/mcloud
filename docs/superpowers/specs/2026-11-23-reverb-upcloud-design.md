# Reverb UpCloud stand-in — design

Date: 2026-11-23. Status: draft for approval.

## Intent

mcloud is building an agent that runs on clients' servers and is managed from the dashboard in
`apps/web` (cPanel-like: software installs, firewall, web console). Developers need real servers
to build and test that against, without paying UpCloud or touching customers.

Reverb (a Tailscale host, `bentley@reverb`, set up 2026-11-21/22) already runs LXD and has proven it
can host disposable Ubuntu VMs with internet, ufw, an interactive console and snapshot reset. This
project makes the dashboard's existing **Servers** pages drive those VMs: a small service on reverb
answers the slice of the UpCloud API that `apps/web` uses, and `apps/web` gets a configurable API base
URL. The app's server code otherwise stays as it is, so what developers test is what ships.

## Goals

- From a local dev dashboard **or the staging site**, signed into the **spiritb** org, a developer can
  create and list servers in the dashboard, and each one is a real LXD VM on reverb. The stand-in
  also serves view, start, stop, restart, rename and delete through the API (`/api/org/…/servers/[uuid]`
  already implements them), verified by tests and the smoke script.
- A created server accepts `ssh -i <hostname>.pem root@<ip>` from reverb using the private key the
  dashboard shows once, as with UpCloud.
- No charges, no wallet movement, no `server_billing` rows for reverb servers.
- The stand-in lives in the monorepo, is typechecked and tested by CI, and is deployed to reverb
  with one script.
- **Staging always uses reverb** for servers, and shares the live site's sign-in: signing in on
  mcloud.co.ke signs you in on staging.mcloud.co.ke.
- **Platform admins** get a button that opens the same page on the other site (staging ↔ live).

## Non-goals

- The server detail page (`/org/[orgSlug]/servers/[uuid]`): rows link to it but it does not exist
  yet. Building it (actions UI, polling while `maintenance`, stop-before-delete) is the next project,
  agreed 2026-11-23.
- Billing of any kind for reverb servers.
- Real public IPs. VMs keep their private `10.77.0.x` address; developers reach them via reverb
  (SSH tunnel), as the reverb doc already describes.
- UpCloud endpoints the app does not call (storage, backups, firewall, IP, network, tags, accounts).
- More than one zone, TLS, or persistence outside LXD.
- The agent itself.

## Anti-goals (failure even if it works)

- The stand-in touches any LXD instance it did not create (for example `agent-test` or developers'
  hand-made VMs).
- The live site (or a Vercel preview) can be pointed at reverb.
- A reverb server is ever charged, or appears in a real customer org.
- Staging can create real UpCloud servers (it must have no real UpCloud token).
- Anything on reverb that Dokploy or the `mcloud-web` container depend on is disturbed.

## Constraints

- **Production database.** Local dev uses the production Supabase project (`qmezqxlplerfomggocfa`);
  there is no staging database. Reverb servers are therefore recorded in the real `servers` table
  under spiritb (`d43798e7-1c87-4bdf-8ae9-8636ea3efb0f`, 0 servers today).
- **Billing** is the deployed edge function `bill-servers` (not in the repo), run by pg_cron. It only
  bills rows in `server_billing` (inner-joined to `servers`, `state = 'started'`). A server with no
  `server_billing` row is never billed or stopped by it. No change to the edge function is needed.
- **Credits gate.** spiritb's wallet holds 200 cents (KSh 2), below the hourly rate of every plan, so
  the create route's affordability check would refuse every create.
- **Plans** must be names in `apps/web/lib/pricing-dc.ts` `PLAN_EUR_PRICE`, or the create route
  rejects them ("No pricing configured") and the form hides them (`plansInTier`).
- **Templates** are grouped by `osFamilyOf(title)`; a title must contain `ubuntu`/`debian` etc.
- **Zones** use real UpCloud ids so `ZONE_META` flags and `DEFAULT_ZONE` (`nl-ams1`) work.
- **Reverb**: Node 22.22 (type stripping on by default), no passwordless sudo, `bentley` is in the
  `lxd` group and can use the LXD socket `/var/snap/lxd/common/lxd/unix.socket`. 8 threads, 14 GiB
  RAM, LXD pool 100 GiB, VM network `lxdbr0` 10.77.0.1/24. Dokploy uses port 3000.
- **Staging runs on reverb.** `staging.mcloud.co.ke` is the Dokploy app `mcloud-web-ptgklp` (Docker
  Swarm service on reverb), with `NEXT_PUBLIC_DEPLOY_ENV=staging`, the **production** Supabase
  project, and today a real `UPCLOUD_API_TOKEN`. `VERCEL_ENV` is not set there. It has the same
  `WORKOS_CLIENT_ID`, `WORKOS_API_KEY` and `WORKOS_COOKIE_PASSWORD` as the live site (hashes match
  the Vercel-pulled `.env.local`), but no `WORKOS_COOKIE_DOMAIN`, so its session cookie is host-only.
  Live sets `WORKOS_COOKIE_DOMAIN=.mcloud.co.ke` (docs/environment.md). Session cookie name:
  `wos-session` (`packages/auth/src/providers/workos.ts`).
- **Admins** are `users.role = 'admin'`; `isPlatformAdmin(userId)` in `apps/web/lib/reach/admin.ts`.
  The staging bar is `apps/web/components/staging-bar.tsx`, rendered by `app/layout.tsx` when
  `isStaging()`.
- **spiritb is test-only** (confirmed 2026-11-23): no real work is owned by it.
- **Repo conventions** (AGENTS.md): Node 24 in CI, `node:test` + `assert` tests run by
  `scripts/run-tests.mjs`, ESLint at 0 errors, strict env mode in Turborepo.

## Approaches considered

1. **TypeScript service in the monorepo, talking to LXD's REST API over its unix socket** — chosen.
   Same language as the app, no dependencies (`node:http`), structured LXD errors and async
   operations, CI-covered, extendable when agent work starts.
2. Same service, shelling out to the `lxc` CLI — simpler start but output parsing and weaker error
   handling; no reason to prefer it when the socket is available.
3. Python stdlib service — quick, but a second language in a TypeScript team's repo.

(Earlier rejected at the product level: a provider abstraction in the app talking to LXD directly —
more app changes, and it would stop testing the real UpCloud code path.)

The user picked approach 1, and picked "production DB + the spiritb test org, billing skipped for
reverb servers" over a separate database (none exists) or disabling billing globally.

For staging, the user picked "staging always uses reverb, shares the live sign-in cookie, and admins
get a staging ↔ live switch" over a per-user toggle between reverb and real UpCloud on one site.

## Design

### Part A — `tools/reverb-upcloud` (runs on reverb)

**Location and runtime.** New directory `tools/reverb-upcloud/`, added to the root `workspaces` so
`turbo run typecheck lint test` covers it. Plain TypeScript run directly by Node's type stripping
(Node 22 on reverb, 24 in CI); no build step, no runtime dependencies.

**Listening and auth.** HTTP on reverb's Tailscale address `100.93.136.94`, port `8731`, paths under
`/1.3`. Every request needs `Authorization: Bearer <token>`; the token comes from
`~/.config/reverb-upcloud/env` (`REVERB_UPCLOUD_TOKEN=…`) on reverb and is compared in constant time.
Missing or wrong token → 401 with UpCloud's error shape. Plain HTTP is acceptable because traffic is
inside the tailnet.

**Error shape.** Always `{"error":{"error_code":"…","error_message":"…"}}` with a fitting status, as
`upcloudFetch` in `apps/web/lib/upcloud.ts` parses it. Codes used: `AUTHENTICATION_FAILED` (401),
`SERVER_NOT_FOUND` (404), `SERVER_STATE_ILLEGAL` (409, e.g. delete while started), `INVALID_REQUEST`
(400), `INSUFFICIENT_RESOURCES` (409, capacity guard), `INTERNAL_ERROR` (500, LXD failure, with the
LXD message).

**Catalog (static).**

| Endpoint | Returns |
| --- | --- |
| `GET /1.3/zone` | one zone: `{id:"nl-ams1", description:"Reverb test host", public:"yes"}` |
| `GET /1.3/plan` | `STARTER-1xCPU-1GB`, `STARTER-1xCPU-2GB`, `STARTER-2xCPU-2GB`, `PREMIUM-1xCPU-1GB`, `PREMIUM-1xCPU-2GB`, `PREMIUM-2xCPU-2GB`, with `core_number`, `memory_amount` (MB), `storage_size` (GB), `storage_tier`, `public_traffic_out`, `zones: {zone: ["nl-ams1"]}` |
| `GET /1.3/storage/template` | Ubuntu 24.04 (`ubuntu:24.04`), Ubuntu 22.04 (`ubuntu:22.04`), Debian 12 (`images:debian/12/cloud`); fixed UUIDs, titles containing the OS family name, `type:"template"`, `state:"online"` |

Plan names map to VM limits exactly (`2xCPU-2GB` → `limits.cpu=2`, `limits.memory=2GiB`).

**Servers.** All state lives in LXD; the service keeps no database. A managed instance is a VM named
`up-<first 8 hex of uuid>` whose config carries `user.upcloud.uuid`, `.title`, `.hostname`, `.zone`,
`.plan`. **Only instances with `user.upcloud.uuid` are ever listed, changed or deleted.**

| Endpoint | Behaviour |
| --- | --- |
| `GET /1.3/server` | all managed instances, mapped |
| `GET /1.3/server/:uuid` | one, mapped; 404 if not managed |
| `POST /1.3/server` | validate, then return **202** with the server in `maintenance` at once; create + start the VM in the background |
| `POST /1.3/server/:uuid/start` | start; returns the server |
| `POST /1.3/server/:uuid/stop` | `stop_type: soft` → graceful stop with the given `timeout` (default 60s), `hard` → force; returns the server |
| `POST /1.3/server/:uuid/restart` | same soft/hard semantics |
| `PUT /1.3/server/:uuid` | `server.title` → updates `user.upcloud.title`; returns the server |
| `DELETE /1.3/server/:uuid` | 409 `SERVER_STATE_ILLEGAL` unless stopped (matches UpCloud and the route's comment); deletes the VM and its disk; 204 |

**Mapping to `UpcloudServer`.** `state`: LXD `Running` → `started`, `Stopped` → `stopped`,
creating/starting/stopping or any in-flight operation → `maintenance`, error/unknown → `error`.
`core_number`/`memory_amount` as strings (as UpCloud returns them). `ip_addresses.ip_address` lists
the VM's `lxdbr0` IPv4 with `access:"public"`, `family:"IPv4"`, so the UI's `publicIpv4()` shows it;
empty until DHCP assigns one.

**Create details.**
- Required: `title`, `hostname` (valid per UpCloud rules), `zone` = `nl-ams1`, a listed `plan`,
  exactly one `storage_device` with `action:"clone"`, a listed template UUID and `size`.
- `size` must be 10–50 GB (reverb has a 100 GiB pool); larger → 400 with a clear message.
- **Capacity guard:** refuse with `INSUFFICIENT_RESOURCES` when managed VMs' memory plus the new
  plan would exceed 8 GiB (configurable in the env file), leaving room for Dokploy and hand-made VMs.
- `login_user.ssh_keys` → cloud-init so `root` accepts those keys over SSH (cloud images block root
  by default; this must be undone). `hostname` → cloud-init hostname. `networking` and `metadata`
  are accepted and ignored.
- If background creation fails, the instance (if any) is left in place showing `error`, so the
  developer can see and delete it; the LXD error goes to the service log.

**Running on reverb.** A systemd **user** unit (`reverb-upcloud.service`) with lingering enabled for
`bentley` so it runs without a login and survives reboots (`loginctl enable-linger` for one's own user
normally needs no sudo; if polkit refuses, the user runs it once with sudo). Logs to journald.
`tools/reverb-upcloud/deploy.sh` copies the source to `~/reverb-upcloud` on reverb, installs the unit
and restarts it; it creates the env file with a random token on first run and prints it once.

**Tests.** Pure parts — request validation, plan/template tables, LXD instance → `UpcloudServer`
mapping, error shaping, capacity arithmetic — as `node:test` files in the workspace, run in CI. The
LXD client sits behind a small interface so handlers are tested against a fake. A smoke script
(`smoke.sh`, run by hand against reverb) creates a 1 GB server, waits for `started`, SSHes in with the
returned key, stops, renames and deletes it.

### Part B — `apps/web` changes

- **`lib/upcloud.ts`:** `BASE = process.env.UPCLOUD_API_BASE ?? 'https://api.upcloud.com/1.3'`, plus an
  exported `isReverbUpcloud()` that is true when `UPCLOUD_API_BASE` is set to anything other than the
  real URL. Reverb mode is **allowed only** when `NODE_ENV === 'development'` (`next dev`) or
  `NEXT_PUBLIC_DEPLOY_ENV === 'staging'`; if the base is non-default anywhere else, every call throws,
  so the live site and Vercel previews can never be pointed at reverb.
- **`app/api/org/[orgSlug]/servers/route.ts` POST**, only when `isReverbUpcloud()`:
  - the org slug must be in `REVERB_UPCLOUD_ORGS` (comma-separated, default `spiritb`), else 403
    "Reverb test servers can only be created in a test org";
  - skip the affordability check, `seedServerBilling` and the first-hour `adjustWallet`;
  - everything else (validation, `createServer`, `recordServer`, returning `privateKey`) unchanged.
  Real UpCloud behaviour is byte-for-byte unchanged when the variable is unset.
- No other route changes: list, detail, actions, rename and delete already go through `lib/upcloud.ts`.
- **Developer setup:** in `apps/web/.env.local`, `UPCLOUD_API_BASE=http://reverb:8731/1.3` and
  `UPCLOUD_API_TOKEN=<token from deploy.sh>`. Documented in `docs/environment.md`; the variables are
  runtime-only, so `turbo.json` needs no build-env entry (verify under strict env mode).
- **Tests:** the reverb-mode decision (base URL detection, the dev/staging-only guard, org allowlist)
  is a small pure function with `node:test` coverage.

### Part C — staging on reverb, shared sign-in, site switch

- **Staging environment** (Dokploy app `mcloud-web-ptgklp`): set `UPCLOUD_API_BASE` to the stand-in,
  **replace** `UPCLOUD_API_TOKEN` with the stand-in's token (removing the real one), set
  `REVERB_UPCLOUD_ORGS=spiritb` and `WORKOS_COOKIE_DOMAIN=.mcloud.co.ke`, then redeploy. The staging
  container must reach the stand-in: verify that a container on reverb can reach
  `100.93.136.94:8731`; if not, the stand-in also listens on the Docker gateway address and staging
  uses that. Changing Dokploy settings is done by the user in Dokploy's UI unless a Dokploy API token
  is provided.
- **Shared sign-in** needs no code: same WorkOS client and cookie password, and the shared cookie
  domain, mean the live site's `wos-session` cookie is valid on staging. Note for the doc: a browser
  that holds an older host-only `wos-session` for staging should clear it once.
- **Site switch button** (code, `apps/web`): for signed-in platform admins only (`isPlatformAdmin`,
  checked server-side; nothing rendered for anyone else), a link to the same path and query on the
  other site. On staging it sits in the staging bar ("Open on live site"); on the live site it sits
  where admins already see admin-only navigation ("Open on staging"). Origins come from two
  constants (`https://mcloud.co.ke`, `https://staging.mcloud.co.ke`) with env overrides. Shown only on
  those two deployments, never in local dev or previews. Unit-test the URL mapping.

### Known side effects

- spiritb's reverb servers are rows in the production `servers` table. The live `/servers` list
  intersects with real UpCloud, so they never show there, and `bill-servers` ignores them (no
  `server_billing` row). The live org overview (`(org)/page.tsx`) reads the table directly, so it
  counts them ("N of M servers running") and "View all" shows an empty list. Accepted: spiritb is
  test-only.
- Staging can no longer create real UpCloud servers (by design).
- Staging, a laptop, now holds live sessions for anyone who visits it signed in; acceptable for
  admins testing, but worth knowing.
- A VM deleted outside the dashboard (e.g. `lxc delete`) leaves an orphan row; the dev list hides it
  (no match in the stand-in's list). Cleanup is by hand in SQL for now.

## Left to the builder

- Internal module layout, how the LXD socket client is written, polling vs. LXD operation waits.
- Exact cloud-init user-data that lets root in with the given key.
- Fixed template UUID values, plan `storage_size`/`public_traffic_out` numbers (use UpCloud's real
  figures where known).
- Whether `deploy.sh` uses `rsync` or `scp`.
- Updating the "Reverb: agent test host" doc with a short section once it works.
- Exact placement and wording of the "Open on staging" link on the live site, and the env-override
  names for the two origins.
- The create form's "charged from your wallet" wording in reverb mode (a small "test server, not
  billed" note is enough).
