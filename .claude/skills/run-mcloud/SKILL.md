---
name: run-mcloud
description: Build, run, and drive mcloud (Menengai Cloud). Use when asked to start mcloud, run it, take a screenshot of its UI, test a page, check if a change renders, or interact with the running app.
---

mcloud is a Next.js (v16, Turbopack) multi-tenant SaaS platform (Menengai Cloud) — a
managed e-commerce / storefront builder for Kenyan businesses. As of the Turborepo split it
is an **npm-workspaces monorepo**: the merchant/admin app is `apps/web` (`@mcloud/web`), the
customer storefront is `apps/storefront`, shared code lives in `packages/*`. Drive the
running app via `node .claude/skills/run-mcloud/driver.mjs`, or via raw Playwright importing
from `node_modules/playwright`.

## Prerequisites

Node 20+ and npm already in this repo. No additional OS packages needed on Windows.

`playwright` is a root devDependency, so `npm install` provides the package. Its browser
binaries must be installed once (and again after a Playwright bump):

```bash
npx playwright install chromium
```

## Setup

```bash
npm install
```

Env vars are in `.env.local` (committed; Supabase, WorkOS, Paystack/M-Pesa keys). No extra
setup needed for local dev.

## Run (agent path)

This is a Turborepo monorepo, so `npm run dev` at the root runs **every** app's dev server.
To run just the web app on a fixed port, filter to it and pass `--port` AFTER `--` (the `--`
is required — turbo rejects `--port` as its own flag, which is the #1 way this breaks):

```bash
# Terminal 1 — start the web app (blocks; run in background or separate shell)
npx turbo run dev --filter=@mcloud/web -- --port 3000
# Equivalent: (cd apps/web && npm run dev -- --port 3000)

# Wait for ready (Git Bash poll loop — avoids fixed sleeps):
for i in $(seq 1 50); do curl -sf http://localhost:3000/api/health >/dev/null 2>&1 && { echo ready; break; }; sleep 1; done
# PowerShell:
# while (-not (try { Invoke-WebRequest http://localhost:3000/api/health -UseBasicParsing -ErrorAction Stop } catch { $null })) { Start-Sleep 1 }

# Terminal 2 — use the driver
node .claude/skills/run-mcloud/driver.mjs smoke
node .claude/skills/run-mcloud/driver.mjs screenshot /
node .claude/skills/run-mcloud/driver.mjs screenshot /docs
node .claude/skills/run-mcloud/driver.mjs nav /auth/login
```

The storefront app is `--filter=@mcloud/storefront` (run it on a different port, e.g. 3001).

Driver commands:

| command | what it does |
|---|---|
| `smoke` | Screenshots all key public routes, checks `/api/health` |
| `screenshot <path> [out.png]` | Navigate and screenshot one page |
| `nav <path>` | Print final URL + title (follows redirects) |

Screenshots land in `$SHOT_DIR` (default `/tmp/mcloud-shots/`; on Windows that's
`C:\Users\<you>\AppData\Local\Temp\mcloud-shots\`). Override with `SHOT_DIR=...` — useful for
keeping a run's shots alongside its logged results (see "Logging test runs" below).

**Inline Playwright script** — for custom flows, import directly:

```js
import { createRequire } from 'module';
const require = createRequire(process.cwd() + '/package.json');
const { chromium } = require('playwright');

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.goto('http://localhost:3000');
await page.waitForTimeout(1500);
await page.screenshot({ path: '/tmp/shot.png' });
await browser.close();
```

**Auth:** in production `/auth/login` hands off to `https://spiritb.uk/go/mcloud` (Spiritbulb
sign-in). Under `next dev` it redirects to **`/dev-login`** instead: a local WorkOS Magic Auth form
(email → 6-digit code → `wos-session` cookie). `/auth/logout` is the WorkOS sign-out route.

**Auth-gated pages** (`/admin`, `/org/...`) redirect to login without a session. To get one
headless, call the two APIs behind `/dev-login` with a cookie jar. The code goes to the person's
inbox, so **ask them for the email and the code**; never guess or reuse a code.

```bash
JAR=<scratch dir>/jar.txt
curl -s -c $JAR -b $JAR -X POST localhost:3000/api/auth/send-code \
  -H 'content-type: application/json' --data '{"email":"<their email>"}'      # → {"ok":true}
curl -s -c $JAR -b $JAR -X POST localhost:3000/api/auth/verify \
  -H 'content-type: application/json' --data '{"email":"<their email>","code":"<code>"}'
curl -s -b $JAR -o /dev/null -w '%{redirect_url}\n' localhost:3000/org     # → /org/<their org>
```

Then load the jar into Playwright with `context.addCookies()` (parse the Netscape file; lines
starting `#HttpOnly_` are real cookies, not comments). The session lasts as long as WorkOS's, so
reuse the jar across runs instead of sending new codes. Keep the jar and any shots of signed-in
pages out of git: they show real people's data.

**Server pages** (`/org/<org>/servers/<uuid>`) need a server the org owns. Locally, `.env.local`
points `UPCLOUD_API_BASE` at Reverb (`tools/reverb-upcloud`, LXD VMs on the `reverb` tailnet
host; `apps/web/lib/reverb-mode.ts` decides, and only allows it under `next dev` or on staging).
Servers created in a test org (`spiritb` by default, `REVERB_UPCLOUD_ORGS`) are never billed. An
`AUTHENTICATION_FAILED ... using the API token` error means the request reached real UpCloud
(Reverb says "using the given token"), so `UPCLOUD_API_BASE` was not picked up. Set `SERVER_AGENT_MODE=mock` on the dev server to see
the Apps, Domains and Firewall sections with mock-agent data. Under `next dev` with Reverb the panel also
shows its sample sections (Metrics, Logs, Console, Backups), badged "Sample".

**Health check** (no browser needed):

```bash
curl http://localhost:3000/api/health   # → {"status":"ok"}
```

## Logging test runs (manual-verification docs)

Capture each meaningful manual test as a dated note so results accumulate and the process
can be improved over time. Write to `docs/test-runs/YYYY-MM-DD-<topic>.md` with: what was
tested, the command(s), pass/fail per route. Only the note is committed: screenshots, videos
and logs under `docs/test-runs/` are gitignored, so they stay on your machine. Describe what a
shot showed in the note instead of relying on the image, e.g.:

```bash
SHOT_DIR=docs/test-runs/2026-06-30-anon-cleanup/shots \
  node .claude/skills/run-mcloud/driver.mjs smoke | tee docs/test-runs/2026-06-30-anon-cleanup/smoke.log
```

This is a lightweight convention, not a rigid schema — refine it as we learn what's useful.

## Run (human path)

```bash
(cd apps/web && npm run dev)   # → http://localhost:3000  (Ctrl-C to stop)
```

## Gotchas

- **`--port` must come after `--`** — `npm run dev -- --port 3000` at the repo root passes
  `--port` to *turbo*, which errors with "unexpected argument '--port'". Use the
  `--filter=@mcloud/web -- --port 3000` form, or run from inside `apps/web`.
- **Dev uses Turbopack** — the web `dev` script is `next dev --turbopack`. (Build uses plain
  `next build`.) This is Next.js 16.
- **Git Bash path conversion on Windows** — `/support` becomes
  `C:/Program Files/Git/support` when passed as a CLI arg. The driver auto-corrects this for
  both `screenshot` and `nav`. To disable globally in Git Bash, prefix with `MSYS_NO_PATHCONV=1`.
  PowerShell does not do this conversion.
- **Client pages can render blank on first load** — hydration takes ~1.5s. The driver's
  `waitForTimeout(1500)` covers it; `networkidle` alone is insufficient (Next fires it before
  hydration completes).
- **Benign hydration console warnings** — pages may log a React "hydration mismatch" warning
  (often a browser-extension `caret-color` tweak). The smoke test flags these with ⚠ but they
  are not failures.
- **Supabase calls need connectivity** — `.env.local` points at the live Supabase project
  (`qmezqxlplerfomggocfa.supabase.co`). Empty data in dev usually means a network issue; a
  404 on an org that exists, or "column does not exist" errors, mean `.env.local` still points
  at the retired `cuptlifacdkeagrrofni` project.

- **Page reloads itself forever after a dependency was added** — if the dev server ran before
  `npm install` picked up a new package, Turbopack's persistent cache in `apps/web/.next` keeps
  the "Module not found" result. Fast Refresh then rebuilds and reloads on every load, Playwright's
  `goto` times out or ends in `ERR_ABORTED`, and the browser logs "could not finish this Suspense
  boundary". Stop the dev server, delete `apps/web/.next`, start again.
- **Stopping the dev server** — `pkill -f "next dev"` also matches the shell running it when the
  pattern is part of a longer command line; kill the PIDs from `pgrep -f next-server` instead.

## Troubleshooting

- **`unexpected argument '--port' found`**: you ran the root `npm run dev -- --port`; see the
  first gotcha — put `--port` after `--` on a `turbo --filter` command.
- **`Cannot find module 'playwright'`**: `npm install` from the repo root, then
  `npx playwright install chromium`.
- **`EADDRINUSE :3000`**: another dev server holds the port. Find and stop it
  (`pkill -f "next dev"` on Linux/Mac; on Windows find the PID on the port and stop it).
- **Driver screenshots are blank white**: increase `waitForTimeout` from 1500 to 3000.
- **`Cannot navigate to invalid URL ...Program Files/Git...`**: an old driver without the
  `nav` path fix, or a path arg the auto-correct missed — pass `MSYS_NO_PATHCONV=1`.
