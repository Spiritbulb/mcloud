# Agent relay and own servers: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every server agent dials out to a Cloudflare relay instead of listening on 7443, and a machine that is not an UpCloud server (reverb) can be added and managed from the panel.

**Architecture:** A Worker with one SQLite-backed Durable Object per server holds the agent's WebSocket. The platform posts its usual signed v1 request to the relay in an envelope; the agent runs it through its existing handler and signs the reply with its pinned TLS key, which the platform verifies. Own servers are `servers` rows with `kind = 'own'` whose machine facts come from the agent instead of UpCloud.

**Tech Stack:** Next 16 / TypeScript 6 (`apps/web`), `@mcloud/agent-protocol`, Go 1.27 agent (`tools/server-agent`), Cloudflare Workers + Durable Objects (WebSocket Hibernation API), `wrangler`, Postgres migrations.

**Spec:** `docs/superpowers/specs/2026-12-03-agent-relay-design.md`

## Global Constraints

- The v1 contract in `docs/server-agent.md` (request signing, endpoints, JSON shapes, error codes) does not change; only the transport does.
- Connect canonical: `mcloud-agent-connect-v1\n<server id>\n<timestamp>`; reply canonical: `mcloud-agent-reply-v1\n<server id>\n<request nonce>\n<status>\n<sha256 hex of reply body>`. Both ECDSA-SHA256 (ASN.1, base64url) by the agent's P-256 TLS key.
- Clock skew limit 60 s (`MAX_CLOCK_SKEW_SECONDS`).
- Platform timeouts unchanged: 5 s health, 15 s default, 180 s image run. Reply cap 5 MB; agent request body cap 1 MB.
- Reconnect backoff: 1 s doubling to 60 s, with jitter. Keep-alive every 60 s. HTTPS heartbeat unchanged (60 s).
- Only relay `410` with code `removed` makes the agent exit 78; everything else is retried.
- Relay URL stored in `/var/lib/mcloud/agent/relay.json`; `state.json` stays written once at enrolment.
- Relays: `relay.mcloud.co.ke` (production), `relay-staging.mcloud.co.ke` (staging). Workers Free plan; SQLite-backed Durable Objects only.
- Env (runtime, web): `SERVER_AGENT_RELAY_URL`, `SERVER_AGENT_RELAY_SECRET`. Worker vars: `PLATFORM_ORIGIN`; Worker secret: `RELAY_SECRET`. Names only in docs, never values.
- `servers.kind text not null default 'cloud'`, check `kind in ('cloud','own')`. `backend` keeps meaning "which deployment". Own rows get a platform-generated uuid in `upcloud_uuid`.
- Adding an own server is platform-admin only (`requireAdmin` / `users.role = 'admin'`) and audited (`recordAudit()`); acting on one follows the normal panel rules (`runPanelAction`, `canManageServers`).
- Protected containers: Swarm-managed (label `com.docker.swarm.service.name`) or named in `config.json` `protected`. Refusal: `409 conflict`, message "This container keeps the server running and can't be changed from the panel."
- Agent binary stays under the 15 MB limit in `tools/server-agent/build.sh`.
- Don't pin the relay release in `AGENT_RELEASE` while production has `SERVER_AGENT_INSTALL=1` and no production relay.
- Repo rules from `AGENTS.md`: every `app/api/**/route.ts` starts with `// @route-kind:`; schema changes start as a file in `migrations/`; pure logic in `*-logic.ts` with a sibling `.test.ts`; commits `type(scope): summary` with no co-author lines; low-memory machine, run turbo with `--concurrency=1`.

## Review Focus

1. **A second connection for the same server while the first is mid-request.** Expect: the new socket replaces the old one, in-flight requests on the old one fail fast as `unreachable` (not hang to their timeout). Test in Task 4 (`replaces the old socket and fails its pending requests`).
2. **A reply whose signature is missing, wrong, or for another nonce (relay tampering or replay).** Expect: `AgentError('unreachable')`, body never parsed, a log line. Test in Task 5 (`rejects a reply signed for another nonce`).
3. **Reinstall agent changes the pinned certificate while the relay has the old one cached.** Expect: the new agent's first connect fails against the cache, the relay drops the cache, refetches, and the second attempt succeeds. Test in Task 4 (`refetches the certificate after a failed check`).
4. **A request arrives while no agent is connected (server off, agent restarting).** Expect: `503` immediately, mapped to `unreachable` with the existing customer message; never waits for `timeoutMs`. Test in Task 4 (`answers 503 at once with no agent`).
5. **A reply larger than one WebSocket message can carry (logs, big container lists).** Expect: delivered whole up to 5 MB, refused as "more data than expected" above it. Test in Task 7 (`reply of 4 MB arrives whole`) and Task 4 (`reassembles a chunked reply`).

---

### Task 1: Protocol: relay envelopes, connect and reply signatures, vectors

**Files:**
- Create: `packages/agent-protocol/src/relay.ts`, `packages/agent-protocol/src/relay.test.ts`
- Modify: `packages/agent-protocol/package.json` (export `./relay`), `packages/agent-protocol/src/vectors.ts`, `packages/agent-protocol/scripts/gen-vectors.ts`
- Create (generated): `packages/agent-protocol/vectors/relay.json`
- Modify: `tools/server-agent/internal/protocol/` (new `relay.go`, `relay_test.go` reading `vectors/relay.json`)

**Interfaces:**
- Produces (TS, `@mcloud/agent-protocol/relay`):
  - `CONNECT_PROTOCOL = 'mcloud-agent-connect-v1'`, `REPLY_PROTOCOL = 'mcloud-agent-reply-v1'`
  - `type RelayRequest = { id: string; method: 'GET'|'POST'|'PUT'|'DELETE'; path: string; headers: Record<string,string>; body: string /* base64 */; timeoutMs: number }`
  - `type RelayReply = { id: string; status: number; body: string /* base64 */; signature: string }`
  - `type RelayFrame = { type: 'request'; request: RelayRequest } | { type: 'reply'; reply: RelayReply } | { type: 'chunk'; id: string; seq: number; last: boolean; data: string } | { type: 'ping' } | { type: 'pong' }`
  - `connectCanonical(serverId: string, timestamp: number): string`
  - `verifyConnect(certPem: string, h: { server?: string|null; timestamp?: string|null; signature?: string|null }, now?: number): { ok: true; serverId: string } | { ok: false }`
  - `replyCanonical(serverId: string, nonce: string, status: number, body: Uint8Array): string`
  - `verifyReply(certPem: string, serverId: string, nonce: string, reply: RelayReply): boolean`
  - `parseRelayRequest(v: unknown): RelayRequest | null`, `parseRelayReply(v: unknown): RelayReply | null`
  - `CONNECT_VECTOR`, `REPLY_VECTOR` (fixed P-256 key and stored signatures, like `HEARTBEAT_VECTOR`)
- Produces (Go, `internal/protocol`): `ConnectCanonical(serverID string, ts int64) string`, `ReplyCanonical(serverID, nonce string, status int, body []byte) string`, `type RelayRequest`, `type RelayReply`, `type RelayFrame` with the same JSON tags.

- [ ] **Step 1: Write the failing tests** in `relay.test.ts`: `connectCanonical matches the vector`; `verifyConnect accepts the vector`; `verifyConnect refuses a timestamp 61 s off`; `verifyConnect refuses another server id`; `replyCanonical matches the vector`; `verifyReply accepts the vector`; `verifyReply refuses another nonce`; `verifyReply refuses a changed status`; `verifyReply refuses a changed body`; `parseRelayRequest refuses a path not starting with /v1/`; `parseRelayReply refuses a non-integer status`. Assert against `CONNECT_VECTOR`/`REPLY_VECTOR` exact strings.
- [ ] **Step 2: Run** `node --import ../../scripts/ts-resolve.mjs src/relay.test.ts` from `packages/agent-protocol`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `relay.ts`** following `heartbeat.ts` (node:crypto `verify('sha256', …)`, base64url signatures). Generate the vector key once with node and store the PEM and signatures as constants.
- [ ] **Step 4: Add the relay cases to `vectors.ts`**, run `npm run gen:vectors -w @mcloud/agent-protocol`, confirm `vectors/relay.json` exists and `vectors.test.ts` passes.
- [ ] **Step 5: Go side.** Write `relay_test.go` (`TestConnectCanonicalVector`, `TestReplyCanonicalVector`, `TestReplyVectorVerifies`) reading `../../../../packages/agent-protocol/vectors/relay.json` the way the heartbeat vector test does; implement `relay.go`. Run `go vet ./... && go test -race ./internal/protocol/` in `tools/server-agent`. Expected: PASS.
- [ ] **Step 6: Run** `npm test -w @mcloud/agent-protocol && npm run typecheck -w @mcloud/agent-protocol`. Expected: PASS.
- [ ] **Step 7: Commit** `feat(agent-protocol): relay envelopes and connect/reply signatures`.

### Task 2: Migration: `servers.kind`, own rows skipped by the reconciler

**Files:**
- Create: `migrations/20261203_servers_kind.sql`
- Modify: `apps/web/lib/servers-db.ts`, `apps/web/lib/server-reconcile-logic.ts`, `apps/web/lib/server-reconcile-logic.test.ts`, `packages/db/src/database.types.ts` (regenerate)

**Interfaces:**
- Produces: `export type ServerKind = 'cloud' | 'own'`; `ServerRow` gains `kind: ServerKind`; `ReconcileRow` gains `kind`; `createOwnServerRow(input: { orgId: string; title: string; createdBy: string; backend: ServerBackend }): Promise<{ id: string; uuid: string }>` (inserts `kind='own'`, `lifecycle='active'`, `state='started'`, `zone='own'`, `plan='own'`, `upcloud_uuid = crypto.randomUUID()`).

- [ ] **Step 1: Write the failing test** in `server-reconcile-logic.test.ts`: `own servers are never reconciled` — a `kind:'own'` row with no matching VM produces no actions.
- [ ] **Step 2: Run** it; expected FAIL (row is treated as missing).
- [ ] **Step 3: Write the migration**: `alter table public.servers add column if not exists kind text not null default 'cloud'`, `add constraint servers_kind_check check (kind in ('cloud','own'))`. Filter `kind = 'cloud'` in `reconcilePlan` and in `listRowsForReconcile`. Add `createOwnServerRow`.
- [ ] **Step 4: Apply** with `npm run db:migrate` (needs `DATABASE_URL` in `.env`), then `npm run sb-typegen -w @mcloud/web`. Expected: `db:status` lists nothing pending; `kind` appears in `database.types.ts`.
- [ ] **Step 5: Run** `npm test -w @mcloud/web`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(servers): kind column for own servers`.

### Task 3: Platform: certificate route for the relay, relay URL in enrol and heartbeat answers

**Files:**
- Create: `apps/web/app/api/agent/relay/cert/route.ts`, `apps/web/lib/server-agent/relay-secret.ts`, `apps/web/lib/server-agent/relay-secret.test.ts`
- Modify: `scripts/route-kinds.mjs` (new kind `relay: [/requireRelaySecret\(/]`), `apps/web/app/api/agent/enrol/route.ts`, `apps/web/app/api/agent/heartbeat/route.ts`, `packages/agent-protocol/src/types.ts` (`EnrolResponse.relayUrl?: string`), `apps/web/lib/server-agent/enrolment-db.ts`, `docs/environment.md`, `docs/api.md` (route kind list)

**Interfaces:**
- Produces: `requireRelaySecret(req: Request): boolean` (constant-time compare against `SERVER_AGENT_RELAY_SECRET`; false when unset); `relayUrl(env = process.env): string | null` (https only); `relayCertFor(serverId: string, backend: ServerBackend): Promise<{ status: 'ok'; certPem: string } | { status: 'removed' } | { status: 'not_enrolled' }>` in `enrolment-db.ts`.
- `GET /api/agent/relay/cert?server=<id>` with `x-relay-secret`: `200 {certPem}`; `404 {code:'removed'}` when no row for this deployment or `lifecycle='gone'`; `409 {code:'not_enrolled'}` when no cert yet; `401` bad secret.
- Enrol and heartbeat answers gain `relayUrl` when `relayUrl()` is set.

- [ ] **Step 1: Write the failing tests** in `relay-secret.test.ts`: `refuses when the secret is unset`; `refuses a wrong secret of the same length`; `accepts the right secret`; `relayUrl refuses http`.
- [ ] **Step 2: Run** them; expected FAIL.
- [ ] **Step 3: Implement** `relay-secret.ts`, `relayCertFor`, the route (`// @route-kind: relay`, `export const dynamic = 'force-dynamic'`), and add `relayUrl` to both answers. Register the `relay` kind in `scripts/route-kinds.mjs` with the reason it exists.
- [ ] **Step 4: Run** `npx turbo run typecheck lint test --filter=@mcloud/web --concurrency=1`. Expected: PASS, route-kinds test included, no new lint warnings.
- [ ] **Step 5: Commit** `feat(server-agent): certificate route for the relay and relay URL for agents`.

### Task 4: Relay Worker

**Files:**
- Create: `tools/agent-relay/` workspace: `package.json` (`@mcloud/agent-relay`, scripts `test`, `typecheck`, `deploy:staging`, `deploy:production`), `tsconfig.json`, `wrangler.jsonc` (envs `staging` and `production`, custom domains from Global Constraints, Durable Object binding `SERVERS` → class `ServerRelay` with `new_sqlite_classes` migration), `src/worker.ts`, `src/server-relay.ts`, `src/relay-logic.ts`, `src/relay-logic.test.ts`, `README.md`
- Modify: root `package.json` workspaces (add `tools/agent-relay`)

**Interfaces:**
- Consumes: `@mcloud/agent-protocol/relay` types and canonical strings (signature verification in the Worker uses WebCrypto `ECDSA P-256 SHA-256`; convert ASN.1 to raw r||s).
- Produces (HTTP):
  - `GET /v1/connect` (WebSocket upgrade) with `x-mcloud-server`, `x-mcloud-agent-timestamp`, `x-mcloud-agent-signature` → `101`, or `401`, or `410 {code:'removed'}`.
  - `POST /v1/servers/<id>/request` with `x-relay-secret`, body `RelayRequest` → the agent's `RelayReply` as JSON with status `200`; `401` bad secret; `503 {code:'no_agent'}`; `504 {code:'timeout'}`.
- Produces (pure, `relay-logic.ts`): `derToRawSignature(der: Uint8Array): Uint8Array`; `class PendingRequests { add(id, timeoutMs): Promise<RelayReply>; settle(reply: RelayReply): boolean; failAll(reason: 'replaced'|'closed'): void }`; `class ChunkAssembler { push(frame): RelayReply | null }` (limit 5 MB total, else drop and fail the request); `MAX_FRAME_BYTES = 512 * 1024`.

Behaviour the Durable Object must have: hibernatable WebSocket (`state.acceptWebSocket`, `webSocketMessage`, `webSocketClose`); one socket per server, a newer accepted connect closes the older one and fails its pending requests; certificate cached in DO storage and refetched from `PLATFORM_ORIGIN/api/agent/relay/cert` after a failed check; answers `pong` to `ping`.

- [ ] **Step 1: Write the failing tests** in `relay-logic.test.ts`: `derToRawSignature converts the reply vector's signature`; `pending request resolves on its reply`; `pending request rejects with timeout after timeoutMs`; `failAll rejects every pending request`; `reassembles a chunked reply`; `refuses a chunked reply over 5 MB`; `settle ignores an unknown id`.
- [ ] **Step 2: Run** `npm test -w @mcloud/agent-relay`; expected FAIL.
- [ ] **Step 3: Implement** `relay-logic.ts`, then `server-relay.ts` and `worker.ts` on top of it.
- [ ] **Step 4: Local check with `wrangler dev`** (one process at a time on this machine): `curl -i http://127.0.0.1:8787/v1/servers/00aa11bb-2222-4333-8444-555566667777/request -H 'x-relay-secret: <dev secret>' -d '{}'`. Expected: `503` with `no_agent` (or `400` for the empty envelope; either proves routing and the secret check).
- [ ] **Step 5: Tests for the Review Focus items owned here**: `replaces the old socket and fails its pending requests`, `refetches the certificate after a failed check`, `answers 503 at once with no agent` as tests over the DO's decision functions (factor them into `relay-logic.ts`: `decideConnect(cached, fetched, verify)`, `onRequest(socketPresent)`).
- [ ] **Step 6: Run** `npm test -w @mcloud/agent-relay && npm run typecheck -w @mcloud/agent-relay`. Expected: PASS.
- [ ] **Step 7: Commit** `feat(agent-relay): Worker and Durable Object relay for server agents`.

### Task 5: Platform transport through the relay

**Files:**
- Modify: `apps/web/lib/server-agent/agent-transport.ts` (replace the HTTPS transport), `apps/web/lib/server-agent/index.ts` (`resolveAgentTarget`, `getAgentApi`), `apps/web/lib/server-agent/agent-api.ts` (types only), `apps/web/lib/server-agent/agent-transport.test.ts`, `apps/web/lib/server-panel-page.ts` (`getAgentApi` no longer needs `ip`)
- Create: `apps/web/lib/server-agent/relay-standin.ts` (test helper: an in-process relay on a loopback port that speaks the same `POST /v1/servers/<id>/request` and WebSocket `/v1/connect`; uses the `ws` package as a devDependency of `@mcloud/web`)

**Interfaces:**
- Consumes: Task 1 `verifyReply`, `RelayRequest`; Task 3 `relayUrl()`, env `SERVER_AGENT_RELAY_SECRET`.
- Produces: `type AgentTarget = { relayUrl: string; relaySecret: string; certPem: string }`; `agentRequest<T>(target: AgentTarget, ctx: AgentRequestContext, method, path, opts): Promise<T>` with the same error mapping as today plus: relay `503` → `AgentError('unreachable', <existing message>)`, `504` → `AgentError('timeout', …)`, bad/missing reply signature → `AgentError('unreachable', …)` and `console.error('[server-agent] reply signature check failed', serverUuid)`. `getAgentApi(server: { uuid: string }): Promise<AgentApi>`.

- [ ] **Step 1: Rewrite the failing tests** in `agent-transport.test.ts` against `relay-standin.ts` and a fake agent socket signing with `REPLY_VECTOR`'s key: `GET health round-trips through the relay`; `error body maps to AgentError code and message`; `rejects a reply signed for another nonce`; `rejects an unsigned reply`; `503 from the relay is unreachable`; `504 from the relay is timeout`; `reply over 5 MB is refused`.
- [ ] **Step 2: Run** `node --import ./scripts/ts-resolve.mjs lib/server-agent/agent-transport.test.ts` from `apps/web`; expected FAIL.
- [ ] **Step 3: Implement** the relay transport: build the signed headers exactly as today (`signAgentRequest`, path including query), `fetch` the envelope with `AbortSignal.timeout(timeoutMs + 2000)`, verify the reply with the request's nonce before `JSON.parse`. Delete the `https`/`caPem` code.
- [ ] **Step 4: Run** `npx turbo run typecheck lint test --filter=@mcloud/web --concurrency=1`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(server-agent): platform reaches agents through the relay`.

### Task 6: Agent: dial out, sign replies, stop listening

**Files:**
- Create: `tools/server-agent/internal/relay/client.go`, `client_test.go`, `backoff.go`, `backoff_test.go`
- Modify: `tools/server-agent/internal/api/handler.go` (extract `Dispatch`), `tools/server-agent/internal/state/state.go` (`relay.json`), `tools/server-agent/internal/enrol/enrol.go` and `internal/protocol/types.go` (`EnrolResponse.RelayURL`), `tools/server-agent/internal/heartbeat/heartbeat.go` (pass `relayUrl` from the answer to a callback), `tools/server-agent/cmd/mcloud-agent/main.go` (remove the TLS server; start the relay client), `tools/server-agent/go.mod` (add `github.com/coder/websocket`), `tools/server-agent/cmd/contract-agent/` (drive it through the relay stand-in)

**Interfaces:**
- Consumes: Task 1 Go `RelayFrame`, `ReplyCanonical`; Task 4 HTTP surface.
- Produces:
  - `func Dispatch(ctx context.Context, d *Deps, req protocol.RelayRequest) (status int, body []byte)` in `internal/api`: the same checks as `serve` (auth precheck, 1 MB body cap, `Verify(method, path, headers, body)`, `route`), error bodies as `writeError` writes them.
  - `state.LoadRelay(dir string) string`, `state.SaveRelay(dir, url string) error`.
  - `type relay.Client struct { URL, ServerID string; Key crypto.Signer; Handle func(context.Context, protocol.RelayRequest) (int, []byte); Logf func(string, ...any) }`; `func (c *Client) Run(ctx context.Context) error` returns `*state.ConfigError` only on `410 removed`.
  - `relay.Backoff(attempt int, rnd func() float64) time.Duration`: 1 s × 2^attempt capped at 60 s, ±20% jitter.
  - Replies over `MAX_FRAME_BYTES` (512 KB) are sent as `chunk` frames.

- [ ] **Step 1: Write the failing tests**: `TestBackoffDoublesAndCaps`; `TestDispatchRefusesBadSignature` (401 body); `TestDispatchRunsHealth`; `TestClientSignsConnectHeaders` (against an `httptest` WebSocket server, check the canonical); `TestClientSignsReply` (verify with `ReplyCanonical` and the nonce from the request headers); `TestClientChunksLargeReply`; `TestClient410IsConfigError`; `TestClient401Retries`; `TestRelayURLFileRoundTrip`.
- [ ] **Step 2: Run** `go test ./internal/relay/ ./internal/api/ ./internal/state/`; expected FAIL.
- [ ] **Step 3: Implement**. `serve` keeps working by calling `Dispatch` (it stays for the contract agent's tests); `main.go` no longer calls `ListenAndServeTLS`. The relay URL comes from `relay.json`, else the enrol answer, and is updated from heartbeat answers. The agent keeps its keep-alive `ping` every 60 s.
- [ ] **Step 4: Run** `go vet ./... && go test -race ./...` in `tools/server-agent`, then `./build.sh 0.4.0-dev` and check the size line. Expected: PASS, binary under 15 MB.
- [ ] **Step 5: Contract test.** Build `go build -o bin/contract-agent ./cmd/contract-agent`, run `node --import ./scripts/ts-resolve.mjs lib/server-agent/agent-contract.test.ts` from `apps/web`. Expected: 7/7 pass through `relay-standin.ts`, plus `reply of 4 MB arrives whole` (a `GET /v1/containers/<name>/logs` fixture in the contract agent sized to 4 MB).
- [ ] **Step 6: Commit** `feat(server-agent): dial out to the relay and sign every reply`.

### Task 7: Agent and panel: protected containers

**Files:**
- Modify: `tools/server-agent/internal/api/containers.go`, `containers_test.go`, `tools/server-agent/internal/docker/client.go` (read `Labels`), `tools/server-agent/internal/state/state.go` (`Config.Protected []string`), `packages/agent-protocol/src/types.ts` (`Container.protected?: boolean`), `apps/web/app/(merchant)/org/[orgSlug]/servers/[uuid]/apps/apps-view.tsx`, `apps/web/lib/server-agent/mock.ts`, `apps/web/lib/server-agent/install-script.ts` (+ test)

**Interfaces:**
- Produces: `func isProtected(c protocol.Container, labels map[string]string, protected []string) bool`; `Container.Protected bool \`json:"protected,omitempty"\``.

- [ ] **Step 1: Write the failing tests**: Go `TestSwarmContainerIsProtected`, `TestConfigListedContainerIsProtected`, `TestStopProtectedIs409` (exact message from Global Constraints), `TestDeleteProtectedIs409`, `TestRestartProtectedIs409`, `TestLogsOfProtectedAllowed`; TS `install script keeps protected across a reinstall` (the script reads `protected` from the old `config.json` before wiping and writes it back).
- [ ] **Step 2: Run** them; expected FAIL.
- [ ] **Step 3: Implement**. In `apps-view.tsx`, a protected container shows a lock icon with the title "Keeps the server running" and no start/stop/restart/delete buttons. The mock marks one sample container protected.
- [ ] **Step 4: Run** `go test -race ./...` and `npx turbo run typecheck lint test --filter=@mcloud/web --concurrency=1`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(server-agent): protect Swarm and listed containers from panel changes`.

### Task 8: Own servers in the panel

**Files:**
- Modify: `tools/server-agent/internal/api/handler.go` (`health` adds `machine`), `tools/server-agent/internal/protocol/types.go`, `packages/agent-protocol/src/types.ts` (`AgentHealth.machine?: { hostname: string; os: string; cores: number; memoryBytes: number; ip?: string }`), `apps/web/lib/server-panel-page.ts`, `apps/web/lib/servers-db.ts`, `apps/web/app/(merchant)/org/[orgSlug]/(org)/servers/page.tsx`, `apps/web/app/(merchant)/org/[orgSlug]/servers/[uuid]/server-shell.tsx`, `.../[uuid]/page.tsx`, `.../[uuid]/settings/page.tsx`, `.../[uuid]/actions.ts`, `apps/web/lib/server-agent/heartbeat-logic.ts`
- Create: `apps/web/lib/own-server-logic.ts`, `apps/web/lib/own-server-logic.test.ts`, `.../[uuid]/settings/remove-own-server.tsx`

**Interfaces:**
- Consumes: Task 2 `ServerKind`, `ServerRow.kind`.
- Produces: `ownServerDetail(row: { upcloud_uuid: string; title: string }, health: AgentHealth | null, online: boolean): UpcloudServerDetail` (state `'started'` when online else `'stopped'`, zone `'own'`, plan `'own'`, hostname/cores/memory from `health.machine`, `ip_addresses` from `machine.ip`); `ownServerOnline(lastSeenAt: string | null, now: number): boolean` (within 3 minutes); `ServerPanel.kind: ServerKind`; server action `removeOwnServerAction(orgSlug, uuid, typedTitle)` through `runPanelAction` (owner/admin), which deletes the row and its enrolments; never calls UpCloud.

- [ ] **Step 1: Write the failing tests** in `own-server-logic.test.ts`: `online within 3 minutes of the last heartbeat`; `offline after 3 minutes`; `detail takes hostname, cores and memory from health.machine`; `detail without health keeps the row title and empty facts`. Go: `TestHealthReportsMachine`.
- [ ] **Step 2: Run** them; expected FAIL.
- [ ] **Step 3: Implement**. `loadServerPanel` reads the row first; for `kind='own'` it skips `getServerDetail` and builds `server` with `ownServerDetail`. The list page merges own rows (from the database) with UpCloud servers. For own servers: no `PowerActions`, no Billing panel, no rename/resize, and Settings shows **Remove from mcloud** instead of Delete server. `actionsAuth` coverage: `actions-auth.test.ts` must still pass with the new action.
- [ ] **Step 4: Run** `go test -race ./...` and `npx turbo run typecheck lint test --filter=@mcloud/web --concurrency=1`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(servers): own servers in the panel`.

### Task 9: Add your own server

**Files:**
- Create: `apps/web/app/(merchant)/org/[orgSlug]/(org)/servers/own/page.tsx`, `.../servers/own/add-own-server.tsx`, `.../servers/own/actions.ts`
- Modify: `apps/web/app/(merchant)/org/[orgSlug]/(org)/servers/page.tsx` (link shown to platform admins only), `apps/web/lib/server-agent/actions-auth.test.ts` if it enumerates action files

**Interfaces:**
- Consumes: Task 2 `createOwnServerRow`; existing `createEnrolment`, `hashEnrolToken`, `recordAudit`, install command builder used by `reinstall-agent.tsx`.
- Produces: `addOwnServerAction(orgSlug: string, title: string): Promise<ActionResult<{ uuid: string; command: string }>>`: session → platform admin (`users.role = 'admin'`) → org exists → `createOwnServerRow` with `backend: serverBackend()` → 24-hour token → `recordAudit({ action: 'server.own.add', … })`.

- [ ] **Step 1: Write the failing test** (pure part in an `own-server-logic.ts` function `ownServerTitleError(title: string): string | null`): empty, over 64 chars and control characters refused; `reverb` accepted.
- [ ] **Step 2: Run** it; expected FAIL.
- [ ] **Step 3: Implement** the page (name field, then the command in a `CopyableText` with "Run this on the server as root. The token works once, for 24 hours."), the action and the link. Non-admins get `notFound()`.
- [ ] **Step 4: Run** `npx turbo run typecheck lint test --filter=@mcloud/web --concurrency=1`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(servers): add your own server (platform admins)`.

### Task 10: Install paths and docs drop 7443

**Files:**
- Modify: `apps/web/lib/server-agent/agent-cloud-init.ts` (+ test), `apps/web/lib/server-agent/install-script.ts` (+ test), `tools/server-agent/mcloud-agent.service`, `tools/reverb-upcloud/images/build-panel-image.sh`, `tools/server-agent/images/upcloud-build-template.md`, `docs/server-agent.md` (Status table, "How the pieces fit", "Transport" rewritten for the relay, "Authentication" adds reply signing, Enrolment adds `relayUrl`, "Not in v1", open question on NAT removed), `docs/environment.md`, `docs/architecture.md`, `docs/CLEANUP.md`

- [ ] **Step 1: Write the failing tests**: `cloud-init opens no port 7443`; `install script opens no port 7443`; the unit-file match test still passes.
- [ ] **Step 2: Run** them; expected FAIL where 7443 is referenced.
- [ ] **Step 3: Remove** every 7443 reference in install paths and the image build; rewrite the doc sections listed above to describe the relay as built.
- [ ] **Step 4: Run** `npx turbo run typecheck lint test --concurrency=1` (whole repo, what CI runs). Expected: PASS.
- [ ] **Step 5: Commit** `docs(server-agent): relay transport; install paths drop 7443`.

### Task 11: Roll out and test on reverb (manual, with Bentley)

No code. Each step needs Bentley's go-ahead because it touches Cloudflare, Vercel, GitHub releases or reverb.

- [ ] **Step 1: Staging relay.** `wrangler secret put RELAY_SECRET --env staging`, `npm run deploy:staging -w @mcloud/agent-relay`; set `SERVER_AGENT_RELAY_URL` and `SERVER_AGENT_RELAY_SECRET` in staging's Dokploy env; redeploy staging. Check: `curl -i https://relay-staging.mcloud.co.ke/v1/servers/<uuid>/request` without the secret answers `401`. Check no Cloudflare Access policy blocks `staging.mcloud.co.ke/api/agent/*`.
- [ ] **Step 2: Release.** Tag `server-agent-v0.4.0`; confirm production has `SERVER_AGENT_INSTALL` off or the production relay is live before pinning; pin `AGENT_RELEASE` 0.4.0.
- [ ] **Step 3: Staging end to end.** Reverb test VMs update through the heartbeat offer; the staging panel shows stats and containers for a reverb VM; stopping a test container works; `ss -ltn` on the VM shows nothing on 7443.
- [ ] **Step 4: Production relay** the same way as Step 1 (`--env production`, Vercel env for `mcloud-web`).
- [ ] **Step 5: Reverb host.** On production, Add your own server "reverb" in `spiritb`; run the command on reverb as root; the panel shows reverb online with its containers; **Stop on `dokploy` is refused** with the protected message; logs of `mcloud-web` load.
- [ ] **Step 6: Write up** `docs/test-runs/2026-12-XX-agent-relay/README.md` (checks and timings, like `2026-12-02-go-agent-prepared-image`), and commit `test(servers): agent relay on reverb`.
