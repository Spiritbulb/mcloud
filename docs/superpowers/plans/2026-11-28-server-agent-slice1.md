# Server agent slice 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A real agent on each new staging server that enrols itself, serves health, stats and containers under the v1 contract, and a Servers panel that talks to it.

**Architecture:** The contract code (signing, types, validation) moves to `packages/agent-protocol`, shared by `apps/web` and a new `tools/server-agent` workspace (Node HTTPS server on 7443, Docker Engine API over the Unix socket, shipped as a Node single-executable binary from GitHub Releases). Server creation passes cloud-init `user_data` that installs the agent with a one-time token; the agent calls `POST /api/agent/enrol` once, and the platform pins its certificate from then on.

**Tech Stack:** TypeScript 6, Node 24 (`node:https`, `node:crypto`, `node:test`), Next 16 route handlers, Supabase (service-role), esbuild + Node SEA (`postject`), GitHub Actions, cloud-init, Docker Engine API v1.41, LXD (reverb stand-in).

**Spec:** `docs/superpowers/specs/2026-11-28-server-agent-slice1-design.md` (read it; the contract is `docs/server-agent.md`).

## Global Constraints

- Contract v1: HTTPS on **7443**; headers `x-mcloud-server`, `x-mcloud-timestamp`, `x-mcloud-nonce`, `x-mcloud-signature`; clock skew **60 s**; nonce 16–64 alphanumerics, repeats refused; all auth failures `401` `{"error":{"code":"unauthorized",…}}` with no detail.
- Agent request bodies capped at **1 MB**; error `message` is customer-facing, ≤300 chars, never paths, stacks or secrets.
- Error codes the agent may send: `unauthorized`, `not_found`, `invalid`, `conflict`, `docker_unavailable`, `internal`.
- Container rules: names `^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$`; host ports **22, 80, 443, 7443** refused (`400 invalid`); taken name or published port `409`; no privileged, host network, host mounts or extra capabilities; never a shell.
- Agent state in `/var/lib/mcloud/agent/` (mode 0700); certificate valid 10 years; agent idles under 100 MB.
- Enrolment token: 32 random bytes, only its SHA-256 stored, expires **24 h**, single use.
- Agent install happens only when `SERVER_AGENT_INSTALL=1`, `SERVER_AGENT_PLATFORM_URL` and `SERVER_AGENT_SIGNING_KEY` are all set, the pinned release has a SHA-256, and the template is Ubuntu or Debian. Staging only in this slice.
- `features` this agent reports: `["stats","containers"]`. A health reply without `features` means every feature.
- Panel copy: "Installing the panel agent…" (created with an agent, not enrolled yet); "The panel isn't available for this server" (no agent); not-enrolled agent error: "The panel agent hasn't reported in from this server yet."
- Packages never import `apps/*`. Migrations start as a file in `migrations/`. Every route starts with `// @route-kind:`. Match surrounding file style (the server-agent files use 2-space, no semicolons, single quotes).
- Low-memory machine: run `npx turbo run typecheck lint test --concurrency=1`, never alongside a dev server.

## Review Focus

1. **Agent restarts after enrolment** (reboot, crash, `systemctl restart`): it must reload `state.json` and the same certificate, not re-enrol or regenerate, or the platform's pinned certificate stops matching. Test in Task 6.
2. **Docker not installed yet or still starting** when the agent boots (cloud-init installs Docker in the same run): health must answer `docker.running:false` and container calls `503 docker_unavailable`, not crash. Test in Task 4.
3. **Enrol called twice with the same token** (agent retry after a lost response): the second call is `401`; the agent must then keep retrying without wiping its state, and an operator sees why in the journal. Test in Tasks 6 and 8.
4. **A server created with an agent whose enrolment never arrives** (token expired, download hash mismatch): the page must move from "Installing…" to "isn't available", not spin forever. Test in Task 10.
5. **Network counter reset by a reboot mid-month**: `outBytesMonth` must not go negative or jump. Test in Task 3.

---

### Task 1: `@mcloud/agent-protocol` package

Move the shared contract out of `apps/web` with no behaviour change on the web side, and add `features`.

**Files:**
- Create: `packages/agent-protocol/package.json`, `tsconfig.json`, `src/types.ts`, `src/signing.ts`, `src/validation.ts`, `src/features.ts`, `src/signing.test.ts`, `src/validation.test.ts`, `src/features.test.ts`
- Modify: `apps/web/lib/server-agent/types.ts`, `agent-signing.ts`, `agent-logic.ts`, `agent-logic.test.ts`, `mock.ts`; `apps/web/package.json`; `apps/web/next.config.*` (`transpilePackages`)

**Interfaces:**
- Produces (subpath exports, so client components never pull `node:crypto`):
  - `@mcloud/agent-protocol/types`: everything now in `apps/web/lib/server-agent/types.ts` (incl. `AgentError`, `AgentApi`), plus `AgentHealth.features?: AgentFeature[]`, `type AgentFeature = 'stats' | 'containers' | 'apps' | 'domains' | 'firewall'`, `type EnrolRequest = { token: string; certPem: string; version: string }`, `type EnrolResponse = { serverUuid: string; publicKeys: string[] }`.
  - `@mcloud/agent-protocol/signing`: `AGENT_PROTOCOL`, `MAX_CLOCK_SKEW_SECONDS`, `canonicalRequest`, `signAgentRequest`, `verifyAgentRequest`, `SignedParts`, `AgentAuthHeaders`, `VerifyResult` (moved unchanged).
  - `@mcloud/agent-protocol/validation`: `AGENT_PORT_DEFAULT`, `RESERVED_HOST_PORTS`, `validateImageRef`, `validateContainerName`, `isValidPort`, `validateHostPort`, `validateRunInput`, `normalizeDomain`, `validateDomain`, `isIpv4`, `validateFirewallSource`, `checkFirewallRule` (moved unchanged).
  - `@mcloud/agent-protocol/features`: `ALL_FEATURES: readonly AgentFeature[]`, `hasFeature(health: Pick<AgentHealth,'features'> | null | undefined, f: AgentFeature): boolean`.

- [ ] **Step 1: Scaffold the package** like `packages/whatsapp` (private, `exports` map for `./types`, `./signing`, `./validation`, `./features` → `./src/*.ts`, `test` script `node ../../scripts/run-tests.mjs`, `typecheck` script `tsc --noEmit`, devDep `@mcloud/config`). Run `npm install` from the root so the workspace links.
- [ ] **Step 2: Move code with `git mv`** for `agent-signing.ts` → `src/signing.ts` and `types.ts` → `src/types.ts`; cut the validation functions listed above out of `agent-logic.ts` into `src/validation.ts`; move their tests (the signing and validation cases from `agent-logic.test.ts`, and any signing tests) into `src/signing.test.ts` / `src/validation.test.ts`.
- [ ] **Step 3: Leave thin re-exports in web** so no importer changes: `apps/web/lib/server-agent/types.ts` = `export * from '@mcloud/agent-protocol/types'`; `agent-signing.ts` likewise from `/signing`; `agent-logic.ts` re-exports the moved validation names from `/validation` and keeps its UI helpers. Add `"@mcloud/agent-protocol": "^0.0.0"` to `apps/web/package.json` and to `transpilePackages`.
- [ ] **Step 4: Write `features.test.ts`**

```ts
test('a health reply without features has every feature', () => {
  assert.equal(hasFeature({}, 'domains'), true)
  assert.equal(hasFeature(null, 'stats'), false)
})
test('a listed feature set is exact', () => {
  const h = { features: ['stats', 'containers'] as AgentFeature[] }
  assert.equal(hasFeature(h, 'containers'), true)
  assert.equal(hasFeature(h, 'firewall'), false)
})
```
(`null`/`undefined` health means the agent could not be asked, so nothing is offered.)

- [ ] **Step 5: Run it, see it fail, implement `features.ts`, run it, see it pass:** `cd packages/agent-protocol && npm test`.
- [ ] **Step 6: Make the mock report `features: [...ALL_FEATURES]`** in `mock.ts` `health()`.
- [ ] **Step 7: Verify nothing else moved:** `npx turbo run typecheck lint test --concurrency=1 --filter=@mcloud/web --filter=@mcloud/agent-protocol` → all pass, same web test count minus the moved cases.
- [ ] **Step 8: Commit** `refactor(servers): move the agent contract code to @mcloud/agent-protocol`.

### Task 2: Agent workspace, request pipeline and health

**Files:**
- Create: `tools/server-agent/package.json`, `tsconfig.json`, `src/errors.ts`, `src/auth.ts`, `src/auth.test.ts`, `src/http.ts`, `src/http.test.ts`
- Modify: root `package.json` (`workspaces` += `tools/server-agent`)

**Interfaces:**
- Consumes: `verifyAgentRequest`, `signAgentRequest`, `MAX_CLOCK_SKEW_SECONDS` from `/signing`; types from `/types`.
- Produces:
  - `class HttpError extends Error { constructor(status: number, code: AgentErrorCode, message: string) }` and `sendError(res, err: unknown)` (unknown errors → `500 internal`, generic message, logged server-side only).
  - `createAuthenticator(opts: { serverUuid: string; publicKeys: string[]; now?: () => number }): (req: { method: string; path: string; headers: Record<string, string | string[] | undefined>; body: string }) => boolean` — verifies with each key, then records the nonce; a nonce seen within the skew window fails.
  - `type AgentDeps = { auth: ReturnType<typeof createAuthenticator> | null; version: string; startedAt: number; features: AgentFeature[]; docker: DockerClient; stats: { snapshot(): Promise<AgentStats> } }` (`DockerClient` from Task 4; until then tests pass a stub).
  - `createAgentHandler(deps: AgentDeps): (req: IncomingMessage, res: ServerResponse) => void`. Package `exports` `"./handler": "./src/http.ts"` so web's contract test can import it.

- [ ] **Step 1: Scaffold** like `tools/reverb-upcloud` (`"type": "module"`, scripts `test`, `typecheck`, deps `@mcloud/agent-protocol`, devDeps `@mcloud/config`). Use extensionless relative imports (the build bundles; tests use `ts-resolve`). `npm install`.
- [ ] **Step 2: Write `auth.test.ts`** with a generated Ed25519 pair, signing via `signAgentRequest`: valid passes; a second request with the same nonce fails; wrong `x-mcloud-server` fails; timestamp 61 s old fails; body changed after signing fails; a request signed by the second of two trusted keys passes.
- [ ] **Step 3: Run, fail, implement `auth.ts`** (nonce map pruned of entries older than 2× skew on each call), **run, pass.**
- [ ] **Step 4: Write `http.test.ts`** against `createAgentHandler` on a loopback `http.createServer` (plain HTTP in tests; TLS is wired in Task 6):
  - `auth: null` → every path `401` with `{"error":{"code":"unauthorized"}}`.
  - unsigned / badly signed → `401`, identical body to the above.
  - body of 1 MB + 1 byte → `400 invalid` before auth runs.
  - `GET /v1/health` → `{ version, uptimeSeconds, docker: {…}, features: ['stats','containers'] }`, `docker` from `deps.docker.version()` (`null` → `{installed:false,running:false}`; installed-but-down is Task 4's detail).
  - `GET /v1/apps` → `{ "apps": [] }`.
  - `GET /v1/domains`, `GET /v1/firewall`, unknown path → `404 not_found`.
  - a handler throwing a plain `Error('/var/secret')` → `500` whose message does not contain `/var`.
- [ ] **Step 5: Run, fail, implement `http.ts`** (read body with the cap, authenticate on `method`, raw `req.url`, body; route by method + path; JSON responses; `204` with no body), **run, pass.**
- [ ] **Step 6: Commit** `feat(server-agent): request pipeline, health and auth`.

### Task 3: Stats

**Files:**
- Create: `tools/server-agent/src/stats.ts`, `src/stats.test.ts`, `src/fixtures/` (captured `/proc/stat`, `/proc/meminfo`, `/proc/net/dev`, `/proc/net/route` from an Ubuntu VM)
- Modify: `src/http.ts` (`GET /v1/stats`)

**Interfaces:**
- Produces:
  - `parseCpuTimes(procStat: string): { idle: number; total: number }`; `cpuPercent(a, b): number` (0–100, integer).
  - `parseMeminfo(text: string): { usedBytes: number; totalBytes: number }` (used = MemTotal − MemAvailable, kB → bytes).
  - `defaultInterface(procNetRoute: string): string | null`; `parseTxBytes(procNetDev: string, iface: string): number | null`.
  - `type NetState = { month: string; lastTx: number; outBytesMonth: number }`; `nextNetState(prev: NetState | null, txBytes: number, month: string): NetState` (`month` is `YYYY-MM` UTC).
  - `createStatsSampler(io: { readFile(p: string): Promise<string>; statfs(p: string): Promise<{ bavail: bigint|number; blocks: bigint|number; bsize: number }>; cores(): number; loadNet(): NetState | null; saveNet(s: NetState): void; now(): number }): { sample(): Promise<void>; snapshot(): Promise<AgentStats> }` — keeps at most **30** CPU and memory samples, oldest first.

- [ ] **Step 1: Write `stats.test.ts`** from fixtures: exact percentages and bytes for the captured files; `cpuPercent` of identical readings is 0; `history` stops at 30 after 31 samples and drops the oldest; `nextNetState`: first call starts at 0, growth adds the delta, **a smaller `txBytes` (reboot) adds `txBytes` rather than a negative delta**, a new month resets to 0 then counts; disk `usedBytes = (blocks − bavail) × bsize`.
- [ ] **Step 2: Run, fail, implement, run, pass.**
- [ ] **Step 3: Wire `GET /v1/stats`** to `deps.stats.snapshot()`; add a case to `http.test.ts` with a stub.
- [ ] **Step 4: Commit** `feat(server-agent): stats from /proc`.

### Task 4: Docker client and container endpoints

**Files:**
- Create: `tools/server-agent/src/docker.ts`, `src/docker.test.ts`, `src/containers.ts`, `src/containers.test.ts`
- Modify: `src/http.ts`

**Interfaces:**
- Produces:
  - `type DockerClient = { version(): Promise<{ running: boolean; version?: string } | null>; list(): Promise<AgentContainer[]>; run(input: RunContainerInput): Promise<AgentContainer>; action(name: string, action: 'start' | 'stop' | 'restart'): Promise<void>; remove(name: string): Promise<void>; logs(name: string, tail: number): Promise<string[]> }`. `version()` returns `null` when the socket file is absent, `{ running: false }` when it exists but does not answer.
  - `createDockerClient(socketPath = '/var/run/docker.sock'): DockerClient` — HTTP over the Unix socket, paths under `/v1.41`. `list()` fetches `/containers/{id}/stats?stream=false&one-shot=true` in parallel for running containers only (others get 0 CPU and memory). Socket errors → `HttpError(503, 'docker_unavailable', 'Docker is not running on this server.')`; Docker 404 → `not_found`; 409 → `conflict`.
  - Pure helpers, exported for tests: `toAgentContainer(summary: DockerContainerSummary, stats?: { cpuPercent: number; memoryBytes: number }): AgentContainer` (name without leading `/`, `app` from label `mcloud.app`); `createBody(input: RunContainerInput, name: string): object` (only `Image`, `Env`, `ExposedPorts`, `HostConfig.PortBindings`, `HostConfig.RestartPolicy {Name:'unless-stopped'}`, label `mcloud.managed=1`; nothing else); `demuxLogs(buf: Buffer): string[]` (Docker's 8-byte frame headers).
  - `containerRoutes(docker: DockerClient)` used by `http.ts`: list, run (validate with `validateRunInput`; `409` if the name exists or any requested host port is already published by another container; name defaults to a slug of the image), start/stop/restart, delete, logs (`tail` 1–1000, default 200).
- [ ] **Step 1: Write `docker.test.ts`** against a fake Engine: `http.createServer` listening on a socket path in `mkdtemp`. Cases: list maps a real-shaped summary (copy one from `docker` docs into the test) to the contract shape; `run` sends exactly the allowed fields (assert the body the fake received has no `Privileged`, `NetworkMode`, `Binds`, `CapAdd`) and pulls before create; logs demux two stdout and one stderr frame into 3 lines; **missing socket → `version()` is `null`, `list()` throws `503 docker_unavailable`**; fake returns 409 on create → `conflict`.
- [ ] **Step 2: Run, fail, implement `docker.ts`, run, pass.**
- [ ] **Step 3: Write `containers.test.ts`** with a stub `DockerClient`: host port 22 → `400 invalid`; port 8080 already on `web` → `409` naming `web`; name `web` taken → `409`; bad name `-x` → `400`; `tail=5000` → `400`; a valid run returns `{ container }`; delete returns `204`.
- [ ] **Step 4: Run, fail, implement `containers.ts` and the routes, run, pass.** Health's `docker` field now comes from `version()` (`installed: version !== null`).
- [ ] **Step 5: Commit** `feat(server-agent): containers over the Docker Engine API`.

### Task 5: Contract test from the platform's real client

**Files:**
- Create: `apps/web/lib/server-agent/agent-contract.test.ts`
- Modify: `apps/web/package.json` (devDep `"@mcloud/server-agent": "^0.0.0"`)

**Interfaces:**
- Consumes: `createAgentHandler` from `@mcloud/server-agent/handler`; `createAgentApi` (`agent-api.ts`), stub Docker and stats.

- [ ] **Step 1: Write the test:** start `createAgentHandler` on `127.0.0.1:0` with an authenticator trusting a generated key; build `createAgentApi({ baseUrl: 'http://127.0.0.1:<port>' }, { serverUuid, key })`; assert `health()` has `features` `['stats','containers']`; `stats()` returns the stub's numbers; `runContainer` → `listContainers` includes it → `containerAction(name,'stop')` → `containerAction(name,'remove')`; `runContainer` with host port 80 rejects with `AgentError` code `invalid`; a client signing with a different key rejects with code `unauthorized`.
- [ ] **Step 2: Run** `cd apps/web && node --import ../../scripts/ts-resolve.mjs lib/server-agent/agent-contract.test.ts` → PASS (it should pass straight away; a failure is a contract mismatch to fix on whichever side is wrong).
- [ ] **Step 3: Commit** `test(servers): platform client against the real agent handler`.

### Task 6: Agent start-up, certificate and enrolment client

**Files:**
- Create: `tools/server-agent/src/state.ts`, `src/state.test.ts`, `src/tls.ts`, `src/tls.test.ts`, `src/enrol.ts`, `src/enrol.test.ts`, `src/main.ts`, `mcloud-agent.service`

**Interfaces:**
- Consumes: `EnrolRequest`, `EnrolResponse`.
- Produces:
  - `type AgentConfig = { platformUrl: string; enrolToken?: string }`; `type AgentState = { serverUuid: string; platformPublicKeys: string[]; net?: NetState }`.
  - `loadConfig(dir): AgentConfig | null`, `loadState(dir): AgentState | null`, `saveState(dir, s)` (write temp + rename, mode 0600), `clearToken(dir)`.
  - `ensureCertificate(dir): Promise<{ keyPem: string; certPem: string }>` — reuses `tls.key`/`tls.crt` if both exist; otherwise runs `openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 3650 -subj /CN=mcloud-agent -keyout … -out …` via `execFile` (fixed argument list).
  - `enrolOnce(opts: { platformUrl: string; token: string; certPem: string; version: string; fetch?: typeof fetch }): Promise<EnrolResponse>` — `POST {platformUrl}/api/agent/enrol`, refuses a non-`https:` `platformUrl`, validates the response shape.
  - `enrolUntilDone(opts & { sleep(ms): Promise<void>; log(msg: string): void }): Promise<EnrolResponse>` — backoff 5 s doubling to 5 min, forever; logs the HTTP status only, never the token.
  - `startupPlan(config: AgentConfig | null, state: AgentState | null): 'serve' | 'enrol' | 'nothing'` — state present → `serve` (never re-enrol, even if a token is still in config); else config with token → `enrol`; else `nothing` (log and exit 1).
  - `main.ts`: `/var/lib/mcloud/agent` → `startupPlan`; if none, `ensureCertificate`, `enrolUntilDone`, `saveState`, `clearToken`; start `https.createServer({ key, cert }, createAgentHandler(...))` on `0.0.0.0:7443` (before enrolment it serves with `auth: null`, then swaps in the authenticator); start the stats sampler every 60 s.
- [ ] **Step 1: Write tests:** `state.test.ts` (round-trip; file mode 0600; `clearToken` keeps `platformUrl`; `startupPlan` returns `serve` for state + leftover token, `enrol` for config with token and no state, `nothing` for neither); `tls.test.ts` (creates a cert that `new X509Certificate()` parses with ≥3649 days left; **a second call returns the identical PEM**); `enrol.test.ts` with a fake `fetch`: success returns the body; `http:` URL throws; malformed body throws; `enrolUntilDone` retries after 401 and 500 with growing sleeps, and **no logged line contains the token**.
- [ ] **Step 2: Run, fail, implement, run, pass.**
- [ ] **Step 3: Write `mcloud-agent.service`** (`ExecStart=/usr/local/bin/mcloud-agent`, `Restart=always`, `RestartSec=5`, `After=network-online.target docker.service`, `Wants=network-online.target`, `StateDirectory=mcloud/agent`, `StateDirectoryMode=0700`).
- [ ] **Step 4: Commit** `feat(server-agent): certificate, enrolment and start-up`.

### Task 7: Build and release

**Files:**
- Create: `tools/server-agent/build.mjs`, `tools/server-agent/sea-config.json`, `.github/workflows/server-agent-release.yml`
- Modify: `tools/server-agent/package.json` (`build` script; devDeps `esbuild`, `postject`), `src/main.ts` (version from a build-time define, `'dev'` otherwise)

- [ ] **Step 1: `build.mjs`:** esbuild bundles `src/main.ts` to `dist/agent.cjs` (platform node, target node24, CJS, define `AGENT_VERSION` from `package.json` `version`); then `node --experimental-sea-config sea-config.json`, copy `process.execPath` to `dist/mcloud-agent-linux-x64`, `postject` the blob (sentinel `NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2`), write `dist/mcloud-agent-linux-x64.sha256` (`<hex>  mcloud-agent-linux-x64`). Set `version` to `0.1.0`.
- [ ] **Step 2: Verify locally:** `npm run build -w @mcloud/server-agent && ls -la tools/server-agent/dist && (cd tools/server-agent/dist && sha256sum -c mcloud-agent-linux-x64.sha256)` → `OK`. Then run the binary with `MCLOUD_AGENT_DIR` pointing at an empty temp dir (add that override to `main.ts`, default `/var/lib/mcloud/agent`) and see it log that it has nothing to enrol with and exit 1 (`startupPlan` → `nothing`).
- [ ] **Step 3: Workflow** on `push: tags: ['server-agent-v*']`: Node 24, `npm ci`, `npm test -w @mcloud/server-agent`, build, check that the tag equals `server-agent-v<package version>`, `gh release create $TAG dist/mcloud-agent-linux-x64 dist/mcloud-agent-linux-x64.sha256` (`permissions: contents: write`).
- [ ] **Step 4: Commit** `ci(server-agent): build a single binary and release it on tags`. (Pushing the tag is Task 12, with Bentley's go-ahead.)

### Task 8: Enrolment on the platform

**Files:**
- Create: `migrations/20261128_server_agent_enrolment.sql`, `apps/web/lib/server-agent/enrolment-logic.ts`, `enrolment-logic.test.ts`, `enrolment-db.ts`, `apps/web/app/api/agent/enrol/route.ts`
- Modify: `packages/db/src/database.types.ts` (regenerate after applying)

**Interfaces:**
- Produces:
  - SQL: `servers.agent_cert_pem text`, `servers.agent_enrolled_at timestamptz`, `servers.agent_version text`; table `server_agent_enrolments (id uuid pk default gen_random_uuid(), server_id uuid not null references servers(id) on delete cascade, token_hash text not null unique, expires_at timestamptz not null, used_at timestamptz, created_at timestamptz not null default now())`, RLS enabled, no policies; function `enrol_server_agent(p_token_hash text, p_cert_pem text, p_version text) returns text` (security definer, `set search_path = public`, execute revoked from `public`, `anon`, `authenticated`): in one statement block it marks the matching unused, unexpired row used and sets the three server columns, returning `servers.upcloud_uuid`, or `null` when nothing matched.
  - `enrolment-logic.ts`: `newEnrolToken(): string` (base64url of 32 bytes), `hashEnrolToken(token: string): string` (sha256 hex), `parseEnrolRequest(body: unknown): EnrolRequest | null` (token 43 chars base64url, `certPem` ≤ 8 KB, `version` ≤ 32 chars), `isSingleCertificate(pem: string): boolean` (exactly one `BEGIN CERTIFICATE` block and `new X509Certificate` parses it), `platformPublicKeys(env: { SERVER_AGENT_SIGNING_KEY?: string; SERVER_AGENT_EXTRA_PUBLIC_KEYS?: string }): string[]` (SPKI PEM derived from the private key, then any extra PEMs separated by blank lines), `type PanelAvailability = 'on' | 'installing' | 'none'`, `panelAvailability(rec: { enrolledAt: string | null; pendingUntil: string | null }, now: number): PanelAvailability`.
  - `enrolment-db.ts` (`server-only`): `createEnrolment(serverId: string, tokenHash: string, expiresAt: Date): Promise<void>`, `enrolServerAgent(tokenHash, certPem, version): Promise<string | null>` (calls the RPC), `getAgentRecord(upcloudUuid: string): Promise<{ certPem: string | null; enrolledAt: string | null; pendingUntil: string | null }>` (`pendingUntil` = latest unused enrolment's `expires_at`).
- [ ] **Step 1: Write `enrolment-logic.test.ts`:** hash is stable 64-hex; token decodes to 32 bytes; `parseEnrolRequest` rejects missing fields, a 9 KB cert and non-strings; `isSingleCertificate` accepts an `openssl`-made cert (generate in the test with `execFileSync`) and rejects two concatenated certs and a private key; `platformPublicKeys` from a generated key matches `createPublicKey(...).export({type:'spki',format:'pem'})`; `panelAvailability`: enrolled → `on`; not enrolled and `pendingUntil` in the future → `installing`; **expired `pendingUntil` → `none`**; nothing → `none`.
- [ ] **Step 2: Run, fail, implement, run, pass.**
- [ ] **Step 3: Write the migration file**, show it to Bentley, apply that exact SQL (Supabase MCP `apply_migration` or `npm run db:migrate`), then `npm run sb-typegen -w @mcloud/web`.
- [ ] **Step 4: Route** `// @route-kind: public — server agents enrol with a one-time token matched by its hash`. `POST`: parse → `400` on bad shape; `isSingleCertificate` → `400`; `enrolServerAgent(hashEnrolToken(token), …)` → `null` gives `401 {"error":"unauthorized"}`; success gives `{ serverUuid, publicKeys: platformPublicKeys(process.env) }`. No logging of the body. If `platformPublicKeys` is empty (no key configured), `503` before touching the token.
- [ ] **Step 5: Verify** `cd apps/web && npm test` (includes `_route-kinds.test.ts`) → pass.
- [ ] **Step 6: Commit** `feat(servers): agent enrolment route and tables`.

### Task 9: Install the agent when a server is created

**Files:**
- Create: `apps/web/lib/server-agent/agent-cloud-init.ts`, `agent-cloud-init.test.ts`
- Modify: `apps/web/lib/upcloud.ts` (`CreateServerInput.userData?: string` → `user_data`), `apps/web/app/api/org/[orgSlug]/servers/route.ts`

**Interfaces:**
- Consumes: `newEnrolToken`, `hashEnrolToken`, `createEnrolment`; `osFamilyOf`, `listTemplates`.
- Produces:
  - `AGENT_RELEASE: { version: string; url: string; sha256: string }` — initially `{ version: '0.1.0', url: 'https://github.com/Spiritbulb/mcloud/releases/download/server-agent-v0.1.0/mcloud-agent-linux-x64', sha256: '' }`; filled in Task 12.
  - `agentInstallConfig(env: Record<string, string | undefined>, release = AGENT_RELEASE): { platformUrl: string } | null` — null unless `SERVER_AGENT_INSTALL === '1'`, `SERVER_AGENT_SIGNING_KEY` set, `SERVER_AGENT_PLATFORM_URL` is an `https:` origin, and `release.sha256` is 64 hex.
  - `agentUserData(opts: { platformUrl: string; token: string; release: typeof AGENT_RELEASE }): string` — `#cloud-config` with `packages: [docker.io]`, `write_files` for `/var/lib/mcloud/agent/config.json` (mode `0600`, JSON with `platformUrl`, `enrolToken`) and `/etc/systemd/system/mcloud-agent.service` (Task 6's unit, embedded as a string constant), `runcmd` that downloads to a temp path with `curl -fsSL`, checks `echo "<sha256>  <path>" | sha256sum -c -` and **only on success** installs to `/usr/local/bin/mcloud-agent` (0755), `systemctl daemon-reload`, `systemctl enable --now docker mcloud-agent`. All interpolated values JSON-quoted.
  - `isAgentTemplate(title: string): boolean` — `osFamilyOf(title)` is `ubuntu` or `debian`.
- [ ] **Step 1: Write `agent-cloud-init.test.ts`:** `agentInstallConfig` is null for each missing piece (flag off, no key, `http://` URL, empty sha) and set when all are present; `agentUserData` starts with `#cloud-config`, contains the token only inside the config file content, contains `sha256sum -c` before `install`, and the install line is guarded by `&&`; a token containing `"` is safely quoted (parse the YAML with a minimal check: the line count and the JSON in the file parse back to the same token); `isAgentTemplate('Ubuntu Server 24.04 LTS (Noble Numbat)')` true, `'Rocky Linux 9'` false.
- [ ] **Step 2: Run, fail, implement, run, pass.**
- [ ] **Step 3: Wire the route:** before `createServer`, `const install = agentInstallConfig(process.env)`; if set, look up the template title (`listTemplates()`) and require `isAgentTemplate`; when both hold, mint a token and pass `userData`. After the existing `serverRow` lookup, `createEnrolment(serverRow.id, hashEnrolToken(token), now + 24 h)`. A failure there is logged and does not fail the create (the server just shows "isn't available"). The token never enters the response.
- [ ] **Step 4: Verify** `npx turbo run typecheck test --concurrency=1 --filter=@mcloud/web` → pass.
- [ ] **Step 5: Commit** `feat(servers): install the agent through cloud-init on new servers`.

### Task 10: Panel uses the real agent

**Files:**
- Modify: `apps/web/lib/server-agent/index.ts`, `apps/web/lib/server-panel-page.ts`, `servers/[uuid]/layout.tsx`, `server-tabs.tsx`, `page.tsx`, `apps/page.tsx`, `apps/apps-view.tsx`, `network/page.tsx`
- Test: `apps/web/lib/server-agent/enrolment-logic.test.ts` (availability, done in Task 8), new cases in `apps/web/lib/server-agent/panel-gate.test.ts`

**Interfaces:**
- Consumes: `getAgentRecord`, `panelAvailability`, `hasFeature`.
- Produces:
  - `index.ts`: `getPanelAvailability(uuid: string): Promise<PanelAvailability>` (mock mode → `'on'`), `resolveAgentTarget(server: { uuid: string; ip?: string }): Promise<AgentTarget>` (no cert or no IP → `AgentError('not_configured', 'The panel agent hasn't reported in from this server yet.')`; else `{ baseUrl: \`https://${ip}:7443\`, caPem }`). `isPanelEnabled()` is removed; grep for callers.
  - `ServerPanel` gains `panelState: PanelAvailability` and `health: AgentHealth | null` (fetched once in `loadServerPanel` when `api` is set; failure → `null` and `loadError`-style message kept for the page). `panelEnabled` stays as `panelState === 'on'`.
  - `panelTabs(health: AgentHealth | null): { apps: boolean; network: boolean }` in a new pure `panel-gate.ts`: `apps` when `containers` or `apps`; `network` when `domains` or `firewall`.
- [ ] **Step 1: Write `panel-gate.test.ts`:** this agent's features → `{ apps: true, network: false }`; mock (all) → both true; `null` → both false.
- [ ] **Step 2: Run, fail, implement `panel-gate.ts`, run, pass.**
- [ ] **Step 3: Wire it:** layout passes `panelTabs(health)` to `ServerTabs`, which hides tabs that are false; `network/page.tsx` 404s unless `network`; `apps/page.tsx` 404s unless `apps`, calls `listApps()` only with `hasFeature(health,'apps')`, and `apps-view.tsx` hides the catalogue section when given no apps list; the overview reuses `panel.health`, calls `listDomains()` only with `hasFeature(health,'domains')`, and hides the domains card otherwise. Overview shows "Installing the panel agent…" for `installing` and "The panel isn't available for this server" for `none` (small muted card, owner-facing, no actions).
- [ ] **Step 4: Verify in mock mode nothing changed:** `/run-mcloud` with `SERVER_AGENT_MODE=mock`, screenshot overview, apps and network tabs → same as before.
- [ ] **Step 5: Verify** `npx turbo run typecheck lint test --concurrency=1` → pass, 0 lint errors, no new warnings.
- [ ] **Step 6: Commit** `feat(servers): panel talks to enrolled agents and hides what they lack`.

### Task 11: Reverb stand-in passes `user_data` through

**Files:**
- Modify: `tools/reverb-upcloud/src/create.ts`, `create.test.ts`, `README.md`

**Interfaces:**
- Produces: `CreateSpec.userData?: string` (parsed from `server.user_data`, string ≤ 64 KB else `invalid`); `cloudInit(hostname, sshKeys, userData?)` returns a MIME multipart (`Content-Type: multipart/mixed`) with the stand-in's cloud-config and, when given, the platform's as a second `text/cloud-config` part with `merge_how: list(append)+dict(recurse_array)` so both `runcmd`/`write_files` lists survive.
- [ ] **Step 1: Write tests:** `parseCreate` keeps `user_data`; rejects 65 KB; `cloudInit` without user data is unchanged (existing test); with user data it is multipart with both parts and the platform part's text is byte-identical.
- [ ] **Step 2: Run, fail, implement, run, pass** (`npm test -w @mcloud/reverb-upcloud`).
- [ ] **Step 3: Commit** `feat(reverb-upcloud): pass the platform's cloud-init through`. Deploying (`tools/reverb-upcloud/deploy.sh`) is in Task 12.

### Task 12: Release, staging config, end-to-end run, docs

Steps marked ⚠ change shared systems; ask Bentley before each.

- [ ] **Step 1: Docs:** `docs/server-agent.md` (Status table; replace "Enrolment (not built)" with what was built incl. `features`, the route, the tables, install via cloud-init, release process and how to bump `AGENT_RELEASE`); `docs/environment.md` (`SERVER_AGENT_INSTALL`, `SERVER_AGENT_PLATFORM_URL`, `SERVER_AGENT_EXTRA_PUBLIC_KEYS`, names only); `docs/README.md` index if needed. Commit `docs(servers): agent slice 1`.
- [ ] **Step 2: Full check:** `npx turbo run typecheck lint test --concurrency=1` and `NODE_ENV=production npx turbo run build --concurrency=1 --filter=@mcloud/web` → pass.
- [ ] **Step 3 ⚠: Push and tag** `server-agent-v0.1.0`; wait for the release workflow; `gh release view server-agent-v0.1.0` shows both files.
- [ ] **Step 4: Pin the release:** copy the `.sha256` hex into `AGENT_RELEASE.sha256`; commit `chore(servers): pin server agent 0.1.0`.
- [ ] **Step 5 ⚠: Deploy the stand-in:** `tools/reverb-upcloud/deploy.sh`, then its `smoke.sh` → `SMOKE OK`.
- [ ] **Step 6 ⚠: Staging env** (Dokploy app `mcloud-web-ptgklp`): `SERVER_AGENT_MODE` unset, `SERVER_AGENT_SIGNING_KEY` (generate per `docs/server-agent.md`; never echo it), `SERVER_AGENT_PLATFORM_URL=https://staging.mcloud.co.ke`, `SERVER_AGENT_INSTALL=1`; redeploy staging from the branch.
- [ ] **Step 7: End to end** on staging in spiritb, written up as `docs/test-runs/2026-11-xx-server-agent-slice1.md`: create a 1 GB Ubuntu server → page shows "Installing…" → within ~5 min it enrols (row has `agent_enrolled_at`) → overview shows health and stats, Network tab absent → Apps tab: run `nginx:alpine` with 8080→80 → listed running → logs show nginx start-up → stop → remove → `systemctl restart mcloud-agent` on the VM and the panel still works (same cert) → delete the server. Also try host port 22 and see the agent's own `invalid` message.
- [ ] **Step 8:** Tick anything relevant in `docs/CLEANUP.md` / `docs/ROADMAP.md`; commit.
