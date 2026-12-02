# Server agent in Go, faster installs, reliable server lifecycle (design)

Date: 2026-12-02. Status: approved and built on `staging` (plan: `docs/superpowers/plans/2026-12-02-server-agent-go-and-reliability.md`). Branch: `staging` (nothing here goes to main until the
agent release joins semantic-release, see "Release").

## Intent

Slice 1 proved the server panel end to end on staging (`docs/test-runs/2026-11-28-server-agent-e2e/`),
but it is not something we can put in front of customers:

- **Size.** The agent is a 127 MB Node single-executable binary. The agent's own code is 33 KB; the rest
  is the Node runtime. It also costs ~50–60 MB of RAM on servers people buy with 1 GB.
- **Speed.** Create-to-enrolled is ~6 minutes, almost all of it cloud-init installing `docker.io`. The
  agent itself starts and enrols in ~3 seconds.
- **Reliability.** Creating, using and deleting servers has gaps where things end half done or silently
  broken (listed under "Reliability" below).

This project fixes those three, in that order of priority, before any new panel features (apps
catalogue, domains, firewall) are built on top. The owner wants every failure listed below to stop
happening, not a subset.

A separate, later project gives the server panel its own shell and sidebar in mcloud's design. It does
not depend on this one and is **out of scope here**.

## Goals

1. **The agent is rewritten in Go** with the same behaviour as the slice 1 agent: enrolment, health,
   stats, containers (list, run, start, stop, restart, remove, logs), the signing and nonce rules, the
   error envelope, the startup and exit-code rules (78 = EX_CONFIG), atomic state files. The contract in
   `docs/server-agent.md` v1 does not change, so the platform side needs no changes to talk to it.
2. **The release binary is under 15 MB** (static, linux/amd64, `CGO_ENABLED=0`, stripped) and the agent
   idles under 20 MB RSS.
3. **Create-to-enrolled under 90 seconds** on staging (reverb) for the default template.
4. **Server lifecycle is reliable** (see "Reliability"): no orphaned VMs, no server that silently never
   gets a panel, deletes that finish or say clearly why not, a delete button, a way to recover a server
   whose agent never enrolled, and the panel knowing whether the agent is alive.
5. **The agent updates itself** when the platform tells it to, with the platform still pinning the hash.
6. Slice 1's two agent gaps are fixed while porting: container `cpuPercent` (always 0) and
   `restartCount` (always 0).

## Non-goals

- New agent features: app catalogue, domains/Caddy, firewall. The contract for them stays a draft.
- The panel's new shell and sidebar (separate project).
- Servers behind NAT / an agent that dials out for commands. (The heartbeat below dials out, but only
  to report liveness; commands still come in on 7443.)
- ARM builds, non-Debian-family templates, installing the agent on servers created before this ships
  (other than through the recovery command below).
- Production rollout. Everything runs on staging; production gets the agent when the release process
  is fixed and the owner turns it on.

## Anti-goals (failure even if it works)

- Weakening anything slice 1 got right: certificate pinning, Ed25519 signatures with server uuid, 60 s
  skew and nonce memory, refusing work before reading oversized or unauthenticated bodies, no shell
  strings built from input, the forbidden container options (privileged, host network, host mounts,
  ports 22/80/443/7443).
- An update path that lets anything other than a platform-signed request choose what binary runs, or
  that installs a binary whose SHA-256 the platform did not pin.
- An agent that can brick itself: a bad update must roll back without someone logging in.
- A customer charged for a VM the platform has lost track of, or a VM left running after "deleted".
- Two copies of the contract that drift silently (TypeScript on the platform, Go in the agent) with
  nothing failing.

## Constraints

- **Contract:** `docs/server-agent.md` v1 is the spec. The Go agent must pass the same behaviour the
  TypeScript tests in `tools/server-agent/src/*.test.ts` describe; those tests are the porting checklist.
- **Platform stays TypeScript.** `packages/agent-protocol` (signing, validation, types, features) keeps
  serving `apps/web`. The Go agent cannot import it.
- **Workspaces:** `tools/server-agent` is an npm workspace today and `apps/web` depends on
  `@mcloud/server-agent` only for `agent-contract.test.ts` (it runs the real handler against the platform
  client). That dependency goes away with the TypeScript agent; the cross-check is replaced (below).
- **CI** runs `npx turbo run typecheck lint test` on Node 24. Go is not installed on the dev machine
  (7 GB RAM; run builds one at a time) and not in CI yet.
- **Release:** main forbids hand-made versions and tags (semantic-release only). CLEANUP.md "Server panel"
  says the agent release must join semantic-release before staging merges to main. Still true.
- **UpCloud** refuses to delete a running server (409). The API route currently answers any failure with
  502, which Cloudflare shows as its own error page.
- **Reverb stand-in** (`tools/reverb-upcloud`) mimics UpCloud for staging; whatever we do with templates
  must work there too.

## Approaches considered (for the agent's size)

| | What | Trade-off |
|---|---|---|
| **A. Rewrite in Go (chosen)** | Static ~8–10 MB binary, ~10 MB RSS, instant start | A second language and a Go CI job; the contract is no longer shared code, so it needs shared test vectors |
| B. TypeScript bundle + Node on the server image | 33 KB agent, shared types kept | A system Node on every customer server to keep patched, can clash with theirs; RAM stays at Node's level |
| C. Keep the SEA binary, gzipped | ~40–45 MB, almost no work | A stopgap: memory and update size unchanged |

The owner picked A.

## Design

### 1. The Go agent

- Lives in `tools/server-agent/` as a Go module (`go.mod`), replacing the TypeScript sources. It is removed
  from the npm workspaces list. Standard library only, if possible; one small dependency is fine where the
  standard library has nothing (none expected: `crypto/ed25519`, `crypto/tls`, `crypto/x509`, `net/http`
  over a unix socket for Docker, `/proc` parsing are all stdlib).
- Same file layout under `/var/lib/mcloud/agent` (`tls.key`, `tls.crt`, `config.json`, `state.json`,
  `net.json`) so an existing slice-1 server could take the Go binary in place. Same atomic-write rule
  (temp file, fsync, rename, fsync dir).
- Same systemd unit (`mcloud-agent.service`, byte-identical to `AGENT_SERVICE_UNIT`; the existing test
  keeps checking it). Possibly one added line for updates (see 4).
- Fixes while porting: `cpuPercent` from two `stats?stream=false` reads or Docker's `precpu_stats`;
  `restartCount` from container inspect. Builder's call how, within the 15 s platform timeout for a list.

### 2. Keeping the two sides of the contract in step

- **Shared test vectors** in `packages/agent-protocol/vectors/` (JSON): signed requests (canonical string,
  headers, key, expected verify result including the failure cases), validation cases (names, images,
  ports, env), and the error envelope. `packages/agent-protocol` tests and the Go tests both read them. A
  vector added on one side and not handled on the other fails a test.
- **Contract test against the real binary:** `agent-contract.test.ts` stops importing the TS handler. Instead
  a CI job builds the Go agent and runs the platform client against it on loopback, with a fake Docker socket.
  When no binary is present (local runs without Go) the test skips with a message instead of failing.
  How the binary is told "loopback test mode" is the builder's call, but it must not be reachable in a
  release build's normal start-up (a build tag or a separate test entry point, not a runtime flag).

### 3. Faster installs

- **Server image with Docker and the agent already on it.** Build our own template per supported OS from
  the stock one: Docker Engine installed and enabled, the agent binary at `/usr/local/bin/mcloud-agent`, the
  unit installed but **not enabled**, no config, no state, cloud-init cleaned so it runs again on clone.
  Cloud-init on a server made from it only writes `config.json` and runs `systemctl enable --now
  mcloud-agent`. Target: enrolled in under 90 s from create.
- The image's agent may be older than the pinned release; it updates itself after enrolment (4). So the image
  only needs rebuilding when the OS or Docker needs it, not on every agent release.
- **Fallback for stock templates** (and until images exist in a zone): today's cloud-init, but downloading the
  ~10 MB Go binary. Still slow because of `apt install docker.io`, but correct.
- The new-server form offers our images for the panel-capable OSes. Which OSes get an image first is an open
  question (below).
- In the reverb stand-in, the equivalent is a prepared LXD image registered as a template in its catalogue.
- How images are built (a script that drives a server and then templatises its disk, Packer, or by hand with a
  documented checklist) is the builder's call; it must be repeatable from the repo.

### 4. Self-update

- New endpoint `POST /v1/update` `{ "version", "url", "sha256" }`, signed like everything else. The agent
  refuses non-`https` URLs and redirects to non-`https`, downloads with a size cap (e.g. 50 MB), checks the
  SHA-256, writes the new binary next to the current one, keeps the old one as `mcloud-agent.previous`,
  renames into place and exits so systemd restarts it. Answers `202` before exiting.
- **Rollback:** if the new binary does not reach a healthy start within a short window (it fails to start, or
  exits before marking itself healthy), the previous binary is restored automatically. The mechanism (a
  systemd `ExecStartPre`/`OnFailure` helper, or a marker file the old binary checks) is the builder's call;
  it must work with no platform involvement.
- The platform keeps `AGENT_RELEASE` as the only source of `url` and `sha256`. The panel's Overview shows the
  agent version, and an **Update agent** button for owners/admins when it is older than the pin. Agents also
  get updated automatically after enrolment if older than the pin (the image case). Whether to push updates to
  every enrolled server automatically later is out of scope.
- `health.features` gains `update` so the platform only calls it on agents that have it.

### 5. Reliability of the server lifecycle

Each item is a failure we have now and what replaces it.

| Failure today | Fix |
|---|---|
| `createServer` succeeds at UpCloud, then `recordServer` (or billing) throws: a VM the org can't see, never billed, never deleted. | Record intent first: insert the `servers` row (state `creating`, no uuid yet) and the enrolment token hash **before** calling UpCloud, then fill in the uuid. If UpCloud fails, mark the row failed and remove it. If a later step fails, the row still points at the VM. Billing seeding is retried by the reconciler, not lost. |
| Enrolment row insert fails after create (error swallowed): the server never gets a panel and nobody knows. | Covered by the row above: the token hash is stored before the VM exists, so this step cannot fail after it. |
| Agent never enrols (bad install, token expired after 24 h, server off for a day), or an enrolled agent dies: panel says "not available" forever, no way out. | Panel shows **"Panel agent didn't connect"** (or "not heard from") with a **Reinstall agent** action for owners/admins: mints a fresh 24 h single-use token and shows a one-line command to run over SSH (they hold the key) that wipes the agent's old state, writes `config.json` and installs/starts the pinned binary. Same command installs the agent on an older server. **Owner decision:** this also works on a server that already enrolled. Re-enrolment replaces the pinned `agent_cert_pem` (so `enrol_server_agent` may overwrite it when the token was minted by a reinstall), and the reinstall is recorded with who did it. The certificate is only ever replaced through a valid token. |
| Delete on a running server: bare 502 (Cloudflare page). No delete button. | **Delete server** button in the panel with a typed-name confirmation. The route marks the row `deleting`, stops the server (hard stop after a soft-stop timeout), waits for `stopped`, deletes it with its storage, then removes the row. Each step is idempotent. Errors come back as JSON with a person-readable message, never a bare 502. |
| Delete that dies half way (function timeout, UpCloud error): row and VM disagree. | The reconciler (below) finishes anything in `deleting`. |
| DB and UpCloud drift (VM deleted in the UpCloud console, VM with no row). | **Reconciler**, a cron route every 5 minutes: finishes `deleting` rows, marks rows whose VM is gone as `gone`, retries missing billing seeds, reports VMs that carry our tag but have no row to the admin. It never deletes a VM it has no row for. |
| Panel can't tell "agent dead" from "port 7443 blocked" from "server off". | **Heartbeat:** the agent posts to `POST /api/agent/heartbeat` every 60 s (version, uptime, docker status), authenticated by its pinned certificate (mTLS is not available on Vercel, so a signature with the agent's TLS key over a timestamp and the server uuid). The platform stores `agent_last_seen_at`. The panel then says which it is: server stopped; agent not heard from in N minutes; agent alive but unreachable on 7443 (firewall/network). |

**Staging shares the production database** (reverb design, 2026-11-23): both deployments read the same
`servers` table but talk to different "UpCloud"s (real UpCloud vs the reverb stand-in). So (calls made in
design review):

- `servers` gains a **`backend`** column (`upcloud` or `reverb`, set at create; existing rows backfilled from
  whether the org/uuid is a reverb one). Every deployment's reconciler, and every lifecycle step, acts **only on
  rows of its own backend**. A row of the other backend is never marked `gone` or finished.
- The lifecycle is a **separate `lifecycle` column** (`creating`, `active`, `deleting`, `gone`), not new values
  of `state`. `state` keeps mirroring UpCloud, so `syncServerCache` and the deployed `bill-servers` function
  (which bills `state = 'started'`) keep working unchanged.
- The migration lands on the live database while production still runs main's code, so it is **additive and
  backward compatible**: new nullable or defaulted columns only. `upcloud_uuid` becomes nullable (for the intent
  row); main's code always sets it, so nothing on main breaks. Intent rows are invisible to main's code paths
  that look rows up by `upcloud_uuid`.

**Billing** (owner decision): charging stops when the person presses Delete (`lifecycle = 'deleting'`), not
when UpCloud confirms. A VM deleted in the UpCloud console stops being billed when the reconciler marks it
`gone`; no automatic refund. A billing seed the reconciler adds late takes the first-hour charge but does not
charge back to creation. `bill-servers` is deployed but not in the repo: **bring its source into the repo**
(the deployed version, unchanged, as its own commit) before changing it to skip rows that are not `active`.

**What runs the reconciler** (call made in design review): a `// @route-kind: cron` route in `apps/web`, gated by
a shared secret, hit every 5 minutes by a GitHub Actions schedule (the `nuru-feed.yml` pattern), one job per
deployment URL. Staging is on Dokploy and production on Vercel, so neither Vercel cron nor pg_cron reaches both.
Until this project reaches main, only the staging URL is scheduled.

### 6. Release

The Go agent is released the way CLEANUP.md already requires before main: semantic-release with
`tagFormat: "server-agent-v${version}"`, counting only commits under `tools/server-agent` and
`packages/agent-protocol`, the platform's config ignoring them, build and publish in the same workflow run, and
the release opening a PR that bumps `AGENT_RELEASE` (`version`, `url`, `sha256`). Until that lands, staging can
keep the manual tag flow (`server-agent-release.yml`, changed to build with Go). The version now lives in the
Go source (set at build time with `-ldflags`) rather than `package.json`.

## Rollout

All on staging, in this order, each step usable on its own:

1. Go agent at parity + vectors + contract test + Go in CI. Release it, pin it, re-run the slice-1 e2e
   checklist on reverb.
2. Lifecycle fixes (intent row, delete button and flow, reconciler, reinstall command) and heartbeat.
3. Self-update.
4. Prepared images **on reverb only** (owner decision): build it, register it in the stand-in's catalogue and
   measure the 90 s target there. The UpCloud image script is written and reviewed but **not run** until the
   production rollout (staging has no real UpCloud token on purpose).

Go is installed locally under the home directory (owner approved), so `go test` runs on the dev machine; CI
also gets a Go job.

Then a new e2e test run written up under `docs/test-runs/`, and CLEANUP.md "Server panel" updated.

## Left to the builder

- Go package layout, test style, how the fake Docker socket works.
- How images are built, as long as it is repeatable from the repo.
- The rollback mechanism for updates, the reconciler's schedule details, the heartbeat signature format
  (documented in `docs/server-agent.md`).
- Whether the lifecycle state is a new column or new values.

## Open questions

- Which OSes get a prepared image first. Builder's default: **Ubuntu 24.04 only** on reverb; the other
  templates keep the slower stock install. Revisit before production.
- Do UpCloud private templates work across zones, or does each zone need its own copy? Changes how images are
  built and named; to be checked against UpCloud's API docs before step 4.
