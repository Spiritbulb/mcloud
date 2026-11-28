# Reverb UpCloud Stand-in Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A service on reverb that answers the slice of UpCloud's API `apps/web` uses with real LXD VMs, plus the `apps/web` changes that let local dev and staging use it, unbilled and limited to test orgs, and an admin staging ↔ live switch.

**Architecture:** `tools/reverb-upcloud` is a dependency-free Node/TypeScript HTTP service (runs by Node type stripping) that keeps no state of its own: LXD instances tagged `user.upcloud.*` are the servers, reached over LXD's unix-socket REST API. `apps/web` picks its UpCloud base URL from `UPCLOUD_API_BASE`, allowed to be non-default only under `next dev` or on staging; in that mode the create route skips all billing and only allows listed orgs.

**Tech Stack:** Node 22 (reverb) / 24 (CI), TypeScript 6 (`erasableSyntaxOnly`), `node:http`, `node:test`, LXD 6.10 REST API, cloud-init, systemd user units, Next 16.

**Spec:** `docs/superpowers/specs/2026-11-23-reverb-upcloud-design.md`

## Global Constraints

- No runtime dependencies in `tools/reverb-upcloud`; only `node:*` modules. Relative imports carry the `.ts` extension (Node runs the files directly).
- No TS syntax that needs transforming (no `enum`, `namespace`, parameter properties): `erasableSyntaxOnly: true`.
- Error bodies are always `{"error":{"error_code":"…","error_message":"…"}}`.
- Service listens on `REVERB_UPCLOUD_HOSTS` (comma list, default `100.93.136.94`), port `REVERB_UPCLOUD_PORT` (default `8731`), paths under `/1.3`.
- Bearer token `REVERB_UPCLOUD_TOKEN` (required, service refuses to start without it), compared with `crypto.timingSafeEqual`.
- The only zone is `nl-ams1`, description `Reverb test host`.
- Plans: `STARTER-1xCPU-1GB`, `STARTER-1xCPU-2GB`, `STARTER-2xCPU-2GB`, `PREMIUM-1xCPU-1GB`, `PREMIUM-1xCPU-2GB`, `PREMIUM-2xCPU-2GB`.
- Disk size 10–50 GB inclusive. Memory cap for managed VMs `REVERB_UPCLOUD_MAX_MEMORY_MIB`, default `8192`.
- Managed instance = VM named `up-<first 8 hex of uuid>` with config `user.upcloud.uuid`, `user.upcloud.title`, `user.upcloud.hostname`, `user.upcloud.zone`, `user.upcloud.plan`. **Never list, change or delete an instance without `user.upcloud.uuid`.**
- `apps/web`: reverb mode only when `NODE_ENV === 'development'` or `NEXT_PUBLIC_DEPLOY_ENV === 'staging'`; org allowlist `REVERB_UPCLOUD_ORGS`, default `spiritb`. With `UPCLOUD_API_BASE` unset, behaviour is unchanged.
- Site origins: live `https://mcloud.co.ke`, staging `https://staging.mcloud.co.ke`, overridable by `NEXT_PUBLIC_LIVE_ORIGIN` / `NEXT_PUBLIC_STAGING_ORIGIN`.
- Repo: tests are `node:test` + `assert` `*.test.ts` files run by `scripts/run-tests.mjs`; CI runs `npx turbo run typecheck lint test`; lint stays at 0 errors.

## Review Focus

1. **Foreign LXD instances** (`agent-test`, developers' own VMs) must never appear in `GET /server` or be touched by any action, even when a client sends their name or a guessed uuid → Task 4 test `ignores instances without user.upcloud.uuid` + Task 5 test `actions on an unmanaged name 404`.
2. **Server requested before its VM exists** (right after `POST /server`, LXD still downloading the image) must show as `maintenance`, not 404, and a failed creation must show `error` and remain deletable → Task 5 tests `pending create is listed as maintenance` and `failed create shows error and can be deleted`.
3. **`UPCLOUD_API_BASE` set on the live site** (copied env) must fail every UpCloud call loudly, never silently talk to reverb → Task 7 test `throws in production build`.
4. **Wrong or missing token, or a malformed JSON body**, must give a 401/400 in UpCloud's error shape, never a crash that kills the service → Task 5 tests `401 without token`, `400 on invalid JSON`.
5. **Delete or rename of a server mid-transition** (`maintenance`) must answer `SERVER_STATE_ILLEGAL` for delete and still work for rename → Task 5 test `delete while maintenance is 409`.

---

### Task 1: Workspace scaffold, catalog and errors

**Files:**
- Create: `tools/reverb-upcloud/package.json`, `tools/reverb-upcloud/tsconfig.json`, `tools/reverb-upcloud/src/catalog.ts`, `tools/reverb-upcloud/src/errors.ts`
- Modify: `package.json` (root `workspaces`: add `"tools/reverb-upcloud"`)
- Test: `tools/reverb-upcloud/src/catalog.test.ts`

**Interfaces:**
- Produces:
  - `type Plan = { name: string; core_number: number; memory_amount: number; storage_size: number; storage_tier: string; public_traffic_out: number; zones: { zone: string[] } }`
  - `type Template = { uuid: string; title: string; os: string; type: 'template'; zone: string; state: 'online'; image: ImageSource }`
  - `type ImageSource = { server: string; protocol: 'simplestreams'; alias: string }`
  - `ZONE_ID = 'nl-ams1'`, `ZONES`, `PLANS: Plan[]`, `TEMPLATES: Template[]`
  - `findPlan(name: string): Plan | undefined`, `findTemplate(uuid: string): Template | undefined`
  - `planLimits(plan: Plan): { cpu: string; memoryMiB: number }`
  - `class ApiError extends Error { status: number; code: string }` (constructor `(status, code, message)`, fields assigned in the body — no parameter properties)
  - `errorBody(code: string, message: string): { error: { error_code: string; error_message: string } }`

- [ ] **Step 1: Scaffold.** `package.json`: name `@mcloud/reverb-upcloud`, private, `"type": "module"`, scripts `test: node ../../scripts/run-tests.mjs`, `typecheck: tsc --noEmit`, `start: node src/main.ts`; devDependency `@mcloud/config`. `tsconfig.json` extends `@mcloud/config/tsconfig.base.json`, include `src/**/*.ts`, adds `"allowImportingTsExtensions": true, "erasableSyntaxOnly": true, "verbatimModuleSyntax": true, "lib": ["es2023"], "types": ["node"], "target": "es2022"`. Run `npm install` at the root so the workspace links.

- [ ] **Step 2: Write the failing test** `catalog.test.ts`:

```ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { PLANS, TEMPLATES, ZONES, findPlan, planLimits, findTemplate } from './catalog.ts'
import { PLAN_EUR_PRICE } from '../../../apps/web/lib/pricing-dc.ts'
import { osFamilyOf } from '../../../apps/web/app/(merchant)/org/[orgSlug]/(org)/servers/new/new-server-logic.ts'

test('every plan has a price in the app', () => {
  assert.deepEqual(PLANS.map(p => p.name), ['STARTER-1xCPU-1GB','STARTER-1xCPU-2GB','STARTER-2xCPU-2GB','PREMIUM-1xCPU-1GB','PREMIUM-1xCPU-2GB','PREMIUM-2xCPU-2GB'])
  for (const p of PLANS) assert.ok(PLAN_EUR_PRICE[p.name], p.name)
})
test('plan limits follow the name', () => {
  assert.deepEqual(planLimits(findPlan('STARTER-2xCPU-2GB')!), { cpu: '2', memoryMiB: 2048 })
  assert.deepEqual(planLimits(findPlan('PREMIUM-1xCPU-1GB')!), { cpu: '1', memoryMiB: 1024 })
})
test('templates are recognised by the form', () => {
  assert.deepEqual(TEMPLATES.map(t => osFamilyOf(t.title)), ['ubuntu', 'ubuntu', 'debian'])
  assert.equal(new Set(TEMPLATES.map(t => t.uuid)).size, 3)
  assert.equal(findTemplate(TEMPLATES[2].uuid)?.image.alias, 'debian/12/cloud')
})
test('one public zone', () => {
  assert.deepEqual(ZONES, [{ id: 'nl-ams1', description: 'Reverb test host', public: 'yes' }])
})
```

- [ ] **Step 3: Run** `cd tools/reverb-upcloud && node --import ../../scripts/ts-resolve.mjs src/catalog.test.ts` → FAIL (module not found).
- [ ] **Step 4: Implement** `catalog.ts` and `errors.ts`. Ubuntu images: server `https://cloud-images.ubuntu.com/releases`, aliases `24.04`, `22.04`; Debian: server `https://images.lxd.canonical.com`, alias `debian/12/cloud`. Titles `Ubuntu Server 24.04 LTS (Noble Numbat)`, `Ubuntu Server 22.04 LTS (Jammy Jellyfish)`, `Debian GNU/Linux 12 (Bookworm)`. Fixed UUIDs of your choosing (constant, valid v4 format). Plan `storage_size`/`public_traffic_out` from UpCloud's published figures for those plans.
- [ ] **Step 5: Run** the test → PASS; `npx tsc --noEmit -p tools/reverb-upcloud` → no errors.
- [ ] **Step 6: Commit** `feat(reverb-upcloud): workspace, catalog and error shape`.

### Task 2: Instance → UpCloud server mapping

**Files:**
- Create: `tools/reverb-upcloud/src/lxd-types.ts`, `tools/reverb-upcloud/src/map.ts`
- Test: `tools/reverb-upcloud/src/map.test.ts`

**Interfaces:**
- Consumes: `findPlan`, `planLimits` (Task 1).
- Produces:
  - `type LxdInstance = { name: string; status: string; config: Record<string, string>; state?: { network?: Record<string, { addresses: { family: string; address: string; scope: string }[] }> } | null }`
  - `type UpcloudServer` — fields exactly as `apps/web/lib/upcloud.ts` `UpcloudServer` (`uuid, title, hostname, state, zone, plan, core_number: string, memory_amount: string, ip_addresses: { ip_address: {address,family,access}[] }`)
  - `type Pending = { uuid: string; title: string; hostname: string; zone: string; plan: string; failed?: string }`
  - `isManaged(i: LxdInstance): boolean`
  - `instanceName(uuid: string): string` → `up-` + first 8 hex chars
  - `toServer(i: LxdInstance, busy: boolean): UpcloudServer`
  - `pendingToServer(p: Pending): UpcloudServer`

- [ ] **Step 1: Write the failing tests** `map.test.ts`, covering: `isManaged` true only with `user.upcloud.uuid`; `instanceName('3f2a9c1e-5b7d-…') === 'up-3f2a9c1e'`; status mapping `Running→started`, `Stopped→stopped`, `Error→error`, `Frozen→error`, any status with `busy=true → maintenance`; `core_number`/`memory_amount` are the strings `'2'`/`'2048'` for `STARTER-2xCPU-2GB`; IPv4 from a non-`lo` interface with `scope: 'global'` appears as `{ address, family: 'IPv4', access: 'public' }`, IPv6 and `lo` excluded, no network → `ip_address: []`; `pendingToServer` gives `maintenance`, or `error` when `failed` is set.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** `map.ts` (types in `lxd-types.ts`).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(reverb-upcloud): map LXD instances to UpCloud servers`.

### Task 3: Create request validation, capacity and cloud-init

**Files:**
- Create: `tools/reverb-upcloud/src/create.ts`
- Test: `tools/reverb-upcloud/src/create.test.ts`

**Interfaces:**
- Consumes: `Plan`, `Template`, `findPlan`, `findTemplate`, `planLimits`, `ZONE_ID`, `ApiError` (Task 1); `LxdInstance`, `Pending`, `instanceName` (Task 2).
- Produces:
  - `type CreateSpec = { title: string; hostname: string; plan: Plan; template: Template; sizeGb: number; sshKeys: string[] }`
  - `parseCreate(body: unknown): CreateSpec` — throws `ApiError(400, 'INVALID_REQUEST', …)` naming the bad field
  - `assertCapacity(managed: LxdInstance[], pending: Pending[], plan: Plan, maxMiB: number): void` — throws `ApiError(409, 'INSUFFICIENT_RESOURCES', …)`
  - `cloudInit(hostname: string, sshKeys: string[]): string`
  - `instanceRequest(uuid: string, spec: CreateSpec): object` — the LXD `POST /1.0/instances` body

- [ ] **Step 1: Write the failing tests:** valid body (shape exactly as `createServer` in `apps/web/lib/upcloud.ts` sends it) parses; each of missing title, invalid hostname (`bad_host`), zone `de-fra1`, unknown plan, unknown template uuid, `action: 'create'`, two storage devices, size `9` and `51` → `ApiError` status 400 code `INVALID_REQUEST`; size `10` and `50` accepted; `networking` and `metadata` ignored. Capacity: with 7168 MiB managed (from `limits.memory`, e.g. `'2048MiB'`/`'2GiB'`) plus pending, a 1 GB plan passes at `maxMiB 8192` and a 2 GB plan throws 409. `cloudInit('web1', ['ssh-ed25519 AAA k'])` starts with `#cloud-config\n`, contains `hostname: web1`, `disable_root: false`, and the key under `ssh_authorized_keys`. `instanceRequest` has `name: 'up-xxxxxxxx'`, `type: 'virtual-machine'`, `source: { type: 'image', mode: 'pull', server, protocol: 'simplestreams', alias }`, config `limits.cpu`, `limits.memory: '<n>MiB'`, `cloud-init.user-data`, all five `user.upcloud.*` keys, and devices `root: { type: 'disk', path: '/', pool: 'default', size: '<n>GiB' }`, `eth0: { type: 'nic', network: 'lxdbr0', name: 'eth0' }`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** `create.ts`. Hostname rule identical to `isValidHostname` in `new-server-logic.ts`. Keys are put into YAML as quoted strings.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(reverb-upcloud): validate creates, cap memory, build cloud-init`.

### Task 4: LXD socket client

**Files:**
- Create: `tools/reverb-upcloud/src/lxd.ts`
- Test: `tools/reverb-upcloud/src/lxd.test.ts`

**Interfaces:**
- Consumes: `LxdInstance`, `isManaged` (Task 2).
- Produces:
  - `interface Lxd { listManaged(): Promise<LxdInstance[]>; create(body: object): Promise<void>; setState(name: string, action: 'start' | 'stop' | 'restart', force: boolean, timeout: number): Promise<void>; setConfig(name: string, config: Record<string, string>): Promise<void>; remove(name: string): Promise<void> }`
  - `createSocketLxd(socketPath: string): Lxd`

- [ ] **Step 1: Write the failing tests** against a stub `http.createServer` listening on a temp unix socket (`os.tmpdir()`): `listManaged` calls `GET /1.0/instances?recursion=2` and **ignores instances without user.upcloud.uuid**; an async response (`{"type":"async","operation":"/1.0/operations/abc"}`) makes the client call `GET /1.0/operations/abc/wait?timeout=600` and resolve when `metadata.status === 'Success'`, reject with the operation's `err` text when `Failure`; a sync error response (`{"type":"error","error":"not found","error_code":404}`) rejects with `not found`; `setConfig` sends `PATCH /1.0/instances/<name>` with `{ config }`; `setState` sends `PUT /1.0/instances/<name>/state` with `{ action, force, timeout }`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** with `http.request({ socketPath, path, method })`, JSON in and out.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(reverb-upcloud): LXD unix-socket client`.

### Task 5: HTTP API

**Files:**
- Create: `tools/reverb-upcloud/src/app.ts`
- Test: `tools/reverb-upcloud/src/app.test.ts`

**Interfaces:**
- Consumes: everything above.
- Produces: `createApp(opts: { lxd: Lxd; token: string; maxMemoryMiB: number; log?: (msg: string) => void }): http.RequestListener`

Behaviour (all per spec "Servers" table): `GET /1.3/zone|plan|storage/template` (wrapped `{zones:{zone}}`, `{plans:{plan}}`, `{storages:{storage}}` without the internal `image` field); `GET /1.3/server` → `{servers:{server:[…]}}` = managed instances + pending entries not yet in LXD; `GET /1.3/server/:uuid`; `POST /1.3/server` → validate, capacity check, add to an in-memory pending map, respond **202** `{server}` in `maintenance`, then `lxd.create` then `setState(start)` in the background; on success drop the pending entry, on failure set `failed` (log it). `POST …/start|stop|restart` → mark uuid busy, respond with the server in `maintenance`, run `setState` in the background (`stop_type: 'hard'` → `force: true`; `timeout` from body, default 60), clear busy when done. `PUT /1.3/server/:uuid` with `server.title` → `setConfig` → `{server}`. `DELETE /1.3/server/:uuid` → 409 `SERVER_STATE_ILLEGAL` unless `stopped` or a failed pending entry; else `remove` (or drop the pending entry) → 204. Unknown uuid → 404 `SERVER_NOT_FOUND`; unknown route → 404 `RESOURCE_NOT_FOUND`; LXD error → 500 `INTERNAL_ERROR` with its message. No request may crash the process.

- [ ] **Step 1: Write the failing tests** with an in-memory fake `Lxd` and the listener on `server.listen(0)`: `401 without token` and with a wrong token; catalog shapes; `400 on invalid JSON`; create returns 202 + `maintenance`; **pending create is listed as maintenance** (fake `create` held on a promise you resolve later); after resolve the list shows the instance `started`; **failed create shows error and can be deleted** (fake `create` rejects); capacity 409; stop returns `maintenance` and calls `setState(name,'stop',false,60)`, `hard` → `force: true`; rename updates title; **delete while maintenance is 409**, delete while `Running` is 409, delete when `Stopped` → 204 and `remove` called; **actions on an unmanaged name 404** (an instance named `agent-test` without tags in the fake is never returned or touched).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** `app.ts`.
- [ ] **Step 4: Run** `npm test -w @mcloud/reverb-upcloud` and `npm run typecheck -w @mcloud/reverb-upcloud` → all PASS.
- [ ] **Step 5: Commit** `feat(reverb-upcloud): UpCloud-shaped HTTP API`.

### Task 6: Entry point, deploy to reverb, smoke test

**Files:**
- Create: `tools/reverb-upcloud/src/main.ts`, `tools/reverb-upcloud/reverb-upcloud.service`, `tools/reverb-upcloud/deploy.sh`, `tools/reverb-upcloud/smoke.sh`, `tools/reverb-upcloud/README.md`

- [ ] **Step 1: `main.ts`** reads env (`REVERB_UPCLOUD_TOKEN` required → exit 1 with a clear message; `REVERB_UPCLOUD_HOSTS`, `REVERB_UPCLOUD_PORT`, `REVERB_UPCLOUD_MAX_MEMORY_MIB`, `LXD_SOCKET` default `/var/snap/lxd/common/lxd/unix.socket`), listens on each host, logs one line per request (method, path, status) to stdout.
- [ ] **Step 2: Unit file** (user unit): `WorkingDirectory=%h/reverb-upcloud`, `EnvironmentFile=%h/.config/reverb-upcloud/env`, `ExecStart=/usr/bin/node src/main.ts`, `Restart=on-failure`, `After=network-online.target`, `WantedBy=default.target`.
- [ ] **Step 3: `deploy.sh [host]`** (default `bentley@reverb`): rsync `src/` (excluding `*.test.ts`) and `package.json` to `~/reverb-upcloud`; install the unit to `~/.config/systemd/user/`; create `~/.config/reverb-upcloud/env` (mode 600) with `REVERB_UPCLOUD_TOKEN=$(openssl rand -hex 32)` only if absent and print the token once; `loginctl enable-linger` (if refused, print the one sudo command for the user); `systemctl --user daemon-reload && systemctl --user enable --now reverb-upcloud && systemctl --user restart reverb-upcloud`.
- [ ] **Step 4: Deploy.** Run `tools/reverb-upcloud/deploy.sh`. Expected: `systemctl --user is-active reverb-upcloud` → `active` on reverb; `curl -s -H "Authorization: Bearer $T" http://reverb:8731/1.3/zone` from this machine → the one zone; without the header → 401 body.
- [ ] **Step 5: `smoke.sh`** (runs on reverb, token from the env file): creates `STARTER-1xCPU-1GB` Ubuntu 24.04 with a fresh ed25519 key, polls until `started` and an IP exists (timeout 5 min), `ssh -i key -o StrictHostKeyChecking=no root@IP hostname` prints the hostname, stops (soft), polls `stopped`, renames, deletes → 204, confirms the instance is gone and `agent-test` still exists. Run it. Expected: final line `SMOKE OK`.
- [ ] **Step 6: Reboot survival:** check `loginctl show-user bentley -p Linger` → `Linger=yes`.
- [ ] **Step 7: README** (purpose, env vars, deploy, smoke, logs via `journalctl --user -u reverb-upcloud`). Commit `feat(reverb-upcloud): systemd deploy and smoke test`.

### Task 7: `apps/web` reverb mode

**Files:**
- Create: `apps/web/lib/reverb-mode.ts`, `apps/web/lib/reverb-mode.test.ts`
- Modify: `apps/web/lib/upcloud.ts:5` (BASE), `apps/web/app/api/org/[orgSlug]/servers/route.ts` (POST credits block and billing calls), `apps/web/app/(merchant)/org/[orgSlug]/(org)/servers/new/page.tsx` + `new-server-form.tsx` (prop `reverb: boolean` and copy), `turbo.json` (`tasks.build.env`: add `UPCLOUD_API_BASE`, `REVERB_UPCLOUD_ORGS`, `VERCEL_ENV`), `docs/environment.md`

**Interfaces:**
- Produces:
  - `UPCLOUD_DEFAULT_BASE = 'https://api.upcloud.com/1.3'`
  - `type ReverbEnv = { base?: string; nodeEnv?: string; deployEnv?: string; orgs?: string }`
  - `readReverbEnv(): ReverbEnv` (from `process.env.UPCLOUD_API_BASE`, `NODE_ENV`, `NEXT_PUBLIC_DEPLOY_ENV`, `REVERB_UPCLOUD_ORGS`)
  - `upcloudBase(env?: ReverbEnv): string` — throws `Error('UPCLOUD_API_BASE is set, but reverb is only allowed in next dev or on staging')`
  - `isReverbUpcloud(env?: ReverbEnv): boolean`
  - `reverbOrgAllowed(orgSlug: string, env?: ReverbEnv): boolean`

- [ ] **Step 1: Write the failing tests:** unset base → default URL, not reverb; base equal to the default → not reverb; `http://reverb:8731/1.3` with `nodeEnv 'development'` → that URL, reverb; with `deployEnv 'staging'` and `nodeEnv 'production'` → reverb; **throws in production build** (`nodeEnv 'production'`, no deployEnv) for both `upcloudBase` and `isReverbUpcloud`; org allowlist default allows `spiritb` only; `' spiritb , acme '` allows both; trailing slash on the base is removed.
- [ ] **Step 2: Run** `cd apps/web && node --import ../../scripts/ts-resolve.mjs lib/reverb-mode.test.ts` → FAIL.
- [ ] **Step 3: Implement** `reverb-mode.ts`; in `upcloud.ts` replace the `BASE` constant with `upcloudBase()` evaluated inside `upcloudFetch`, and re-export `isReverbUpcloud`.
- [ ] **Step 4: Route.** In POST, after field validation: `const reverb = isReverbUpcloud()`. If `reverb && !reverbOrgAllowed(orgSlug)` → 403 `{ error: 'Reverb test servers can only be created in a test org' }`. When `reverb`, skip the whole credits gate (KES price fetch + `canAffordHourlyRate`), `seedServerBilling` and `adjustWallet`; everything else unchanged.
- [ ] **Step 5: Form.** `page.tsx` passes `reverb={isReverbUpcloud()}`; when true the form replaces the three wallet sentences (lines ~274, ~475, ~504) with `Test server on reverb. Not billed.` and shows no top-up link.
- [ ] **Step 6: Verify:** reverb-mode test PASS; `npx turbo run typecheck lint test --filter=@mcloud/web` → PASS, 0 lint errors. Manual: with `UPCLOUD_API_BASE=http://reverb:8731/1.3` and the stand-in token in `.env.local`, `npm run dev`, sign in, open `/org/spiritb/servers/new`, create a 1 GB Ubuntu server: it is created, the private key shows, the IP appears, `ssh -i <key> root@<ip>` from reverb works; the wallet balance is unchanged (still 200 cents) and `select count(*) from server_billing where server_id in (select id from servers where org_id = 'd43798e7-1c87-4bdf-8ae9-8636ea3efb0f')` is 0. Creating in another org returns the 403 message. Delete the test server afterwards via the API (stop then delete) or `smoke.sh` style curl, and remove its `servers` row.
- [ ] **Step 7: Docs.** `docs/environment.md`: `UPCLOUD_API_BASE`, `REVERB_UPCLOUD_ORGS` with one line each and the dev/staging-only rule. Commit `feat(servers): reverb test mode for local dev and staging`.

### Task 8: Staging ↔ live switch for admins

**Files:**
- Create: `apps/web/lib/site-switch.ts`, `apps/web/lib/site-switch.test.ts`, `apps/web/components/site-switch-link.tsx`
- Modify: `apps/web/components/staging-bar.tsx`, `apps/web/app/layout.tsx:104`, `apps/web/app/admin/layout.tsx`, `apps/web/components/admin/admin-shell.tsx`

**Interfaces:**
- Produces:
  - `type Site = 'live' | 'staging'`
  - `siteOrigins(): Record<Site, string>` (defaults + `NEXT_PUBLIC_*` overrides)
  - `otherSite(env: { deployEnv?: string; vercelEnv?: string }): Site | null` — `'live'` on staging, `'staging'` when `vercelEnv === 'production'`, else `null` (local dev, previews)
  - `siteUrl(target: Site, pathAndQuery: string, origins?: Record<Site, string>): string`
  - `<SiteSwitchLink target={Site} className?>` client component: builds the href from `usePathname()` + `useSearchParams()`; label `Open on live site` / `Open on staging`

- [ ] **Step 1: Write the failing tests:** `otherSite` for staging, production, preview (`null`), dev (`null`); `siteUrl('live', '/org/spiritb/servers?x=1')` → `https://mcloud.co.ke/org/spiritb/servers?x=1`; overrides respected; a `pathAndQuery` that is an absolute URL (`https://evil.example/`) is reduced to its path, never used as the host.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** `site-switch.ts` and `site-switch-link.tsx` (wrap `useSearchParams` use in `Suspense`).
- [ ] **Step 4: Staging bar.** `StagingBar` becomes an async server component: if a session exists and `isPlatformAdmin(session.user.id)`, render `<SiteSwitchLink target="live">` after the text; otherwise unchanged. It only renders on staging already (`layout.tsx:104`).
- [ ] **Step 5: Admin shell.** `app/admin/layout.tsx` computes `otherSite({ deployEnv: process.env.NEXT_PUBLIC_DEPLOY_ENV, vercelEnv: process.env.VERCEL_ENV })` and passes it as `siteSwitch?: Site | null` to `AdminShell`, which renders `<SiteSwitchLink target={siteSwitch}>` in `actions` before "Back to platform" when set.
- [ ] **Step 6: Verify:** tests PASS; `npx turbo run typecheck lint test --filter=@mcloud/web` PASS. Manual in dev with `NEXT_PUBLIC_DEPLOY_ENV=staging`: an admin sees "Open on live site" in the bar and the admin header, pointing at the same path on `https://mcloud.co.ke`; a non-admin sees the bar without the link. Commit `feat(admin): staging and live site switch for platform admins`.

### Task 9: Staging cut-over and docs

- [ ] **Step 1: Reachability.** On reverb: `docker run --rm --network dokploy-network curlimages/curl:8.11.1 -s -m5 -o /dev/null -w '%{http_code}\n' http://100.93.136.94:8731/1.3/zone` (use the network `mcloud-web-ptgklp` is attached to, from `docker service inspect`). Expected `401`. If it times out, add the network's gateway address to `REVERB_UPCLOUD_HOSTS`, redeploy, retest with that address.
- [ ] **Step 2: Staging env (user, in Dokploy):** set `UPCLOUD_API_BASE=http://<reachable address>:8731/1.3`, replace `UPCLOUD_API_TOKEN` with the stand-in token, add `REVERB_UPCLOUD_ORGS=spiritb` and `WORKOS_COOKIE_DOMAIN=.mcloud.co.ke`, deploy the `feat/reverb-upcloud` branch build. Check: `docker service inspect` shows no real UpCloud token (its hash differs from `.env.local`'s).
- [ ] **Step 3: Verify on staging:** sign in on `https://mcloud.co.ke`, open `https://staging.mcloud.co.ke/org/spiritb/servers` → already signed in; as admin the bar shows "Open on live site"; create and see a 1 GB server, then clean it up as in Task 7 Step 6.
- [ ] **Step 4: Docs.** Add a "Reverb test servers" section to the "Reverb: agent test host" doc (https://claude.ai/artifact/HRt5PBaBSzBNjh1GPeDzvk): what it is, `.env.local` lines, staging uses it, smoke script, logs, cleanup of orphan rows. Commit any repo doc changes `docs: reverb test servers`.
