# Server agent, slice 1: enrolment, stats and containers (design)

Date: 2026-11-28. Status: draft for approval.

## Intent

The Servers panel in `apps/web` (overview, apps, network tabs) is built against a written contract
(`docs/server-agent.md`) but only ever talks to an in-memory mock. Nothing runs on the customer's
server yet, and the platform cannot find or trust an agent (`resolveAgentTarget()` throws,
`isPanelEnabled()` is mock-only).

This slice builds the real agent and connects the panel to it **end to end for a thin set of
features**: install on server creation, enrolment, health and stats, and containers. The goal is to
prove the hard, cross-cutting parts (install, trust, signing, reachability, the release pipeline)
on a real machine before building the remaining endpoints (app catalogue, domains, firewall) on top.

## Goals

- Creating a server **from staging** (reverb stand-in, spiritb org) installs the agent through
  cloud-init. Within a few minutes of first boot the agent enrols itself and the server's page shows
  live health, CPU/memory/disk and its Docker containers from that VM.
- From the panel an owner/admin can run an image, start/stop/restart/remove a container and read its
  logs, all against the real agent, with the contract's validation and error rules enforced **on
  the agent too**.
- The agent is TypeScript in this monorepo, shares the contract code with `apps/web` (signing,
  types, validation) so the two cannot drift, and is typechecked and tested by the existing CI.
- A tagged release produces a single Linux x64 binary on GitHub Releases that cloud-init downloads
  and verifies by SHA-256.
- Tabs and actions whose endpoints the agent does not implement yet are hidden, not broken.

## Non-goals

- App catalogue recipes, domains/Caddy, firewall. The agent answers `GET /v1/apps` with an empty
  list (valid under the contract) and does not implement domains or firewall at all.
- Agent self-update. Updating means a new release plus re-creating or hand-updating a server.
- Installing the agent on servers that already exist.
- Reaching reverb VMs from local `next dev` (they are private `10.77.0.x`; staging on reverb
  reaches them). Local work keeps using `SERVER_AGENT_MODE=mock` or the loopback fake.
- Non-Debian-family templates. The agent is installed on Ubuntu and Debian only.
- Terminal/console, files, backups, metrics older than 30 minutes (as in the contract's "Not in v1").
- ARM builds.

## Anti-goals (failure even if it works)

- Certificate checks switched off anywhere, or the platform trusting a certificate it did not
  receive through a valid enrolment.
- A secret (the platform's private key, the enrolment token, a container's env values) logged,
  returned to the browser, or stored in plain text where a hash would do.
- The agent shelling out with a string built from request input.
- Production customers seeing a panel that cannot connect, or getting an agent installed on their
  servers in this slice (see "Rollout").
- The agent letting the platform (or anyone) do something on the host the contract does not allow:
  privileged containers, host networking, host mounts, ports 22/80/443/7443.

## Constraints (from the repo as it is)

- **Contract:** `docs/server-agent.md` v1. HTTPS on 7443, self-signed agent certificate pinned by
  the platform (`AgentTarget.caPem`), Ed25519-signed requests with server-uuid, 60 s skew and nonce
  rules, the error envelope and codes. The agent must honour all of it for the endpoints it serves.
- **Packages may not import apps.** The shared contract code currently lives in
  `apps/web/lib/server-agent/` (`agent-signing.ts`, `types.ts`, `agent-logic.ts`), so it has to move
  to a package that both `apps/web` and the agent import.
- **Server creation** (`apps/web/lib/upcloud.ts` `createServer`, called by
  `app/api/org/[orgSlug]/servers/route.ts`) sends no `user_data` today. UpCloud's create API takes a
  `user_data` string (cloud-config or script); templates already run cloud-init (`metadata: 'yes'`).
- **The server uuid is assigned by UpCloud** on create, after `user_data` is already sent, so
  cloud-init cannot carry the uuid. The agent learns it from enrolment.
- **Reverb stand-in** (`tools/reverb-upcloud`) builds its own cloud-config (hostname, SSH keys) into
  LXD's `cloud-init.user-data` and ignores any `user_data` it is sent. It must pass the platform's
  `user_data` through, combined with its own.
- **Staging** runs on reverb (Dokploy), uses the production Supabase project and the reverb
  stand-in for servers, and can reach VMs on `10.77.0.x`. VMs have outbound internet, and reach
  `https://staging.mcloud.co.ke` through Cloudflare with a certificate that verifies (checked
  2026-11-28 from `agent-test`: HTTP 200, `ssl_verify_result` 0), so enrolment over the public origin
  works from reverb VMs.
- The reverb stand-in reports the VM's `10.77.0.x` address with `access: public`, so the platform
  takes the server's public IPv4 address as the agent address on both UpCloud and reverb.
- **Route rules:** every route starts with `// @route-kind:`; the enrolment route is `public` with
  a reason, and must match a stored identifier (the token hash) before changing anything.
- **Migrations** start as a file in `migrations/`.
- **Reverb VMs and small plans have 1 GB of RAM**; the agent should idle well under 100 MB.

## Approaches

**Language and packaging** (decided by Bentley: A).

- **A. TypeScript in the monorepo, shipped as a single Node binary (chosen).** Reuses the signing,
  types and validation code directly, so the contract cannot drift; same test runner and CI. Costs
  roughly a 90 MB download and ~50 MB RSS on the server.
- B. Go static binary. ~10 MB and ~10 MB RSS, natural fit for a host daemon, but a second toolchain
  in CI and a cross-language test to keep signing in step. Worth revisiting only if footprint bites.
- (Dropped) Agent as a Docker container with the Docker socket mounted: needs Docker before the
  agent exists, and the firewall slice would need host networking and NET_ADMIN.

**Transport** (Claude's call, not contested): the agent listens on 7443 as the contract says. UpCloud
servers have public IPs and staging can reach reverb VMs. An agent that dials out would need a relay
because the platform runs on Vercel and cannot hold connections; that is a bigger build whose main
win (local dev against reverb) is out of scope.

**Enrolment** (Claude's call, not contested): one-time token in cloud-init, as the contract's
proposal. Cloud-init has to install the agent anyway, so carrying a token is nearly free, and it is
stronger than trusting the first certificate seen.

## Design

### 1. Shared contract package: `packages/agent-protocol` (`@mcloud/agent-protocol`)

Move `agent-signing.ts`, `types.ts` (including `AgentError`), and the pure validation from
`agent-logic.ts` (names, image references, ports, reserved ports, log tail bounds) out of
`apps/web/lib/server-agent/` into this package, with their tests. `apps/web` re-imports them; its
transport, mock, API client and actions stay where they are. No behaviour change on the web side.

Add to `AgentHealth` an optional `features: string[]` (allowed within v1: new field). This slice's
agent reports `["stats", "containers"]`. The mock reports every feature. A missing `features` means
"everything" so older fakes keep working.

### 2. The agent: `tools/server-agent`

A Node HTTP**S** server on `0.0.0.0:7443`, running as root under systemd (`mcloud-agent.service`,
`Restart=always`). State lives in `/var/lib/mcloud/agent/` (mode 0700):

- `tls.key` / `tls.crt`: an ECDSA P-256 (or Ed25519) self-signed certificate generated on first
  start, long-lived (10 years); the platform pins it, so expiry and hostname do not matter.
- `config.json`: written by cloud-init: `{ platformUrl, enrolToken }`.
- `state.json`: written after enrolment: `{ serverUuid, platformPublicKeys: [pem…] }`. The token is
  deleted from `config.json` once enrolment succeeds.

**Start-up:** load or create the certificate. If not enrolled, enrol (below) with retry and capped
exponential backoff, forever; serve nothing but `401` until enrolled. If enrolled, serve.

**Request handling**, in order: cap the body at 1 MB; verify with the shared verifier (server uuid,
skew, signature against each trusted key); refuse a repeated nonce (in-memory set pruned past the
skew window); route; answer in the contract's envelope. All auth failures are `401 unauthorized`
with no detail. Error messages are customer-facing, never paths or stacks.

**Endpoints in this slice:**

| Endpoint | Source |
|---|---|
| `GET /v1/health` | agent version, process uptime, Docker installed/running/version, `features` |
| `GET /v1/stats` | `/proc/stat`, `/proc/meminfo`, `statfs('/')`, `/proc/net/dev` (public interface); a 1-minute sampler keeps 30 samples of CPU and memory in memory. `outBytesMonth` resets at the month boundary and is a best effort across agent restarts (persist the counter and month in `state.json` at each sample). |
| `GET /v1/containers` and the run/start/stop/restart/delete/logs requests | Docker Engine API over `/var/run/docker.sock` (HTTP over a Unix socket, no CLI, no shell). Run = pull then create+start with only the published ports and env from the request. Docker down → `503 docker_unavailable`. |
| `GET /v1/apps` | `{ "apps": [] }` |

Validation uses the shared package, then the agent adds the checks only it can make: port already
published by another container (`409`), name taken (`409`). The `DELETE` "domain still points here"
rule is vacuous until domains exist.

**Build and release.** `npm run build:binary -w @mcloud/server-agent` bundles to one JS file and wraps it
as a Node single-executable application for linux-x64 (bundler and SEA mechanics are the builder's
call). A GitHub Actions workflow on tags `server-agent-v*` builds it and attaches
`mcloud-agent-linux-x64` and its `.sha256` to a GitHub Release (the repo is public, so downloads
need no credentials). CI's normal run typechecks and tests the agent like any workspace.

### 3. Enrolment

**Migration** `migrations/2026112x_server_agent_enrolment.sql`:

- `servers.agent_cert_pem text`, `servers.agent_enrolled_at timestamptz`, `servers.agent_version text`.
- `server_agent_enrolments (id, server_id → servers on delete cascade, token_hash text unique,
  expires_at, used_at)`, RLS on with no policies (service-role only).

**On server create** (`POST /api/org/[orgSlug]/servers`), when agent install is enabled (see
Rollout) and the template is Debian-family:

1. Mint a random 32-byte token; build `user_data` (below); call `createServer` with it.
2. After `recordServer`, insert `{ server_id, token_hash: sha256(token), expires_at: now + 24h }`.
   The plaintext token is never stored or returned.

**`user_data`** is a cloud-config that: installs Docker (`docker.io` from the distro), downloads the
pinned agent release, checks its SHA-256 (fail closed: no agent if it does not match), writes
`/var/lib/mcloud/agent/config.json` with `platformUrl` and the token, installs and starts the
systemd unit. The pinned version, URL and hash are constants in `apps/web` (bumping the agent is a
commit), built by a pure, tested `agent-cloud-init.ts`.

**`POST /api/agent/enrol`** (web, `// @route-kind: public — server agents enrol with a one-time token`):
body `{ token, certPem, version }`. Hash the token, find an unexpired, unused row; if none, `401`
with no detail. Validate that `certPem` parses as one X.509 certificate. In one update: mark the row
used, set `agent_cert_pem`, `agent_enrolled_at`, `agent_version` on the server. Answer
`{ serverUuid, publicKeys: [pem] }` (the platform's Ed25519 public key(s), derived from
`SERVER_AGENT_SIGNING_KEY`, plus any extra configured for rotation). The platform's own TLS (a real
CA) protects the answer, so the public key does not need to be in `user_data`. Rate-limit by IP if
an existing helper makes that cheap; the token is 256 bits, so brute force is not the concern.

### 4. Platform side

- `resolveAgentTarget(server)` reads `agent_cert_pem` for the server and returns
  `{ baseUrl: https://<server ip>:7443, caPem }`. No cert → `not_configured` with a customer message
  ("The panel agent hasn't reported in from this server yet.").
- `isPanelEnabled()` becomes per server: mock mode, or live mode with `agent_enrolled_at` set.
  `loadServerPanel` already gates tabs on it.
- Tabs and buttons check `health.features`: the Network tab and the app catalogue section are hidden
  when the agent lacks `domains`/`firewall`/`apps`; the overview's domain card is hidden without
  `domains`. The containers part of the Apps tab works.
- The server page shows a distinct "Installing the panel agent…" state for a server created with an
  agent that has not enrolled yet (token row exists, unused, unexpired), and "The panel isn't
  available for this server" for one with no agent (older servers, non-Debian templates).

### 5. Reverb stand-in

`tools/reverb-upcloud` accepts `server.user_data` and combines it with its own cloud-config, so both
run (MIME multi-part, or merging the platform's cloud-config into its own — builder's call; a test
pins that the platform's `runcmd`/`write_files` survive). Redeploy with `deploy.sh`.

### Rollout

- New env: `SERVER_AGENT_PLATFORM_URL` is the HTTPS origin agents enrol with (staging:
  `https://staging.mcloud.co.ke`), written into `user_data`. Explicit rather than derived from the
  request, so a dev or preview origin is never baked into a server (Claude's call).
- New env: `SERVER_AGENT_INSTALL=1` turns on agent install at server creation. Install also requires
  `SERVER_AGENT_PLATFORM_URL` and `SERVER_AGENT_SIGNING_KEY`; missing either means no install. **Set on staging
  only in this slice.** Production keeps it off, so production customers neither get an agent nor
  see the panel. Add it (and confirm `SERVER_AGENT_SIGNING_KEY`) to `docs/environment.md`, and to
  `turbo.json` only if read at build time (it is runtime-only, so it should not be).
- Staging: `SERVER_AGENT_MODE` unset (live), `SERVER_AGENT_SIGNING_KEY` set, `SERVER_AGENT_INSTALL=1`.
- `docs/server-agent.md`: update Status, replace "Enrolment (not built)" with what was built,
  document `features`, the install path and the release process.

### Testing

- Package: the existing signing/validation tests move with the code.
- Agent: unit tests for each `/proc` parser with captured fixtures; the request pipeline (bad
  signature, wrong server, stale, replayed nonce, oversize body → 401/400) using the shared signer;
  container handlers against a fake Docker Engine on a Unix socket in a temp dir.
- Contract test: `apps/web`'s real `agentRequest` against the real agent handler on loopback (as
  `agent-transport.test.ts` does with a fake), covering health, stats, run/list/stop/remove, and an
  error envelope.
- Web: `agent-cloud-init.ts` output; enrolment route logic (valid, expired, reused, bad cert); the
  per-server panel gate; `route-kinds` passes.
- End to end on staging, written up in `docs/test-runs/`: create a server in spiritb → it enrols →
  stats and containers show → run `nginx:alpine` on port 8080 → logs → stop → remove → delete server.

## Left to the builder

Bundler and SEA tooling; certificate algorithm; how the stand-in combines cloud-configs; exact
table/column names; backoff numbers; how the Docker Engine API client is structured; whether
`docker.io` or Docker's own apt repo (prefer distro unless it is too old for the Engine API version
used); UI copy beyond the two states named above.
