# Agent relay and own servers: design

Date: 2026-12-03. Status: draft for review.

## Why

The platform calls each server's agent directly on `https://<ip>:7443`. That only works when the
platform can reach the server. Production runs on Vercel and cannot reach anything behind NAT: not
reverb (Bentley's home server), not the VMs reverb hosts, and not the machines merchants will one day
connect. (Staging happens to run on reverb, through Dokploy and a Cloudflare Tunnel, so it can reach
reverb's VMs; that is luck, not design.)

Two goals, in this order:

1. **Bentley manages reverb itself from the production panel**: its Docker containers, stats and
   logs, the same panel an UpCloud server gets.
2. **Later, merchants connect servers they already own** from their org. Nothing for this is built
   now, but nothing here may block it.

## Goals

- Every agent reaches the platform by dialling **out** to a relay. No inbound port on any server.
- The v1 contract in `docs/server-agent.md` (signed requests, endpoints, JSON, errors) is unchanged.
  Only how the bytes travel changes.
- The platform can still tell that a reply came from the agent it pinned at enrolment, even though a
  relay sits in the middle.
- A server that is not an UpCloud machine ("own server") can be added, enrolled and managed.
- On reverb, the panel cannot stop, restart or delete what keeps reverb running (Dokploy, its
  Postgres, staging).

## Non-goals

- Merchants adding their own servers (the UI is platform-admin only for now; no billing for own
  servers).
- Apps catalogue, domains, firewall: still not built on the agent side; unchanged by this work.
- A terminal or file manager over the relay.
- Keeping the direct `:7443` path as a fallback.

## Anti-goals (a failure even if it works)

- Anyone who is not the enrolled agent can receive the platform's requests for a server, or answer
  them. Requests can carry environment variables for containers; replies drive what the panel shows.
- The relay can forge or alter a reply without the platform noticing.
- A panel click on reverb takes down staging or Dokploy.
- Running the relay needs a paid Cloudflare plan at the scale of a handful of servers.

## Constraints

- **Production is Vercel serverless (fra1).** It cannot hold sockets. Anything long-lived lives in
  the relay.
- **Cloudflare Workers Free plan.** Durable Objects are available on Free when SQLite-backed (since
  April 2025): 100,000 requests and 13,000 GB-s a day; over the limit, calls fail rather than bill.
  Use the WebSocket Hibernation API so an idle connected agent costs no duration. Inbound WebSocket
  messages are billed at 20 per request.
- **Staging and production share one database.** A row's `backend` (`upcloud` = production,
  `reverb` = staging) says which deployment acts on it (`serverBackend()`, `servers-db.ts`,
  `server-reconcile-logic.ts`). An agent trusts only the signing key of the deployment it enrolled
  with, so a server belongs to exactly one deployment.
- **The agent's TLS key is ECDSA P-256** (`tools/server-agent/internal/certs`). The platform pins its
  certificate at enrolment (`servers.agent_cert_pem`) and already verifies heartbeats signed with it.
- The Go agent uses the standard library only. A WebSocket client is not in it; adding one (a small
  client written in the agent, or `golang.org/x/net/websocket` / `nhooyr.io/websocket`) is a builder
  call, but keeping the binary under the 15 MB build limit is not.
- Self-update with automatic rollback already exists (`POST /v1/update`, heartbeat offers), so
  enrolled agents can be moved to a new version without SSH.

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | **Relay on Cloudflare: a Worker plus one Durable Object per server holding the agent's WebSocket.** The platform sends its signed request to the relay, which forwards it down the socket. | Contract unchanged; works behind any NAT with no open port; fits merchant servers later. Costs a new deployable and a WebSocket client in the agent. |
| B | Command queue through Vercel and Supabase: the agent long-polls for commands, the panel writes a row and waits for the result; stats pushed with the heartbeat. | No new infrastructure, but every action takes 1–5 s, reads go up to a minute stale, and long-polls cost Vercel function time. |
| C | A Cloudflare Tunnel per server (reverb already runs cloudflared). | Quickest for reverb alone, but Cloudflare terminates TLS (pinning lost) and every merchant server needs a tunnel in our account. A stopgap only. |

Bentley chose A, and chose to send **every** server through the relay (not only the ones that need
it): one path to build and test, and port 7443 closes everywhere.

## Design

### Pieces

```
 panel (Vercel, production)                       relay.mcloud.co.ke (Worker)
   │  signed v1 request, x-relay-secret              │
   └──► POST /v1/servers/<id>/request ─────────────► Durable Object "<id>"
                                                        │  holds the agent's WebSocket
                                                        ▼
                                           mcloud-agent (dials out, wss)
                                             verifies the platform signature as today,
                                             runs the v1 handler, signs the reply
```

One relay deployment per platform deployment: `relay.mcloud.co.ke` for production and
`relay-staging.mcloud.co.ke` for staging, each configured with its platform's origin and its own
relay secret.

### Agent connects

1. The agent opens `wss://<relay>/v1/connect` with headers `x-mcloud-server` (its server id),
   `x-mcloud-agent-timestamp` and `x-mcloud-agent-signature`: base64url ASN.1 ECDSA-SHA256 by its TLS
   key over

   ```
   mcloud-agent-connect-v1
   <server id>
   <timestamp>
   ```

2. The Worker routes to the Durable Object named by the server id. The object checks the timestamp
   (60 s) and the signature against the server's pinned certificate. It gets the certificate from the
   platform, `GET <platform>/api/agent/relay/cert?server=<id>` with the relay secret (a new route,
   kind `partner`-like: secret-gated; see "Left to the builder" for the route kind), and caches it.
   A server with no pinned certificate, or a failed check, gets `401` and no socket.
3. A newer connection for the same server replaces the older one (an agent restart must not wait for
   the old socket to time out). Because the new one also had to prove the pinned key, this is not a
   takeover path.
4. The agent reconnects with backoff (1 s doubling to 60 s, with jitter) and sends a keep-alive
   every 60 s. The existing HTTPS heartbeat stays as it is.
5. **Only a removed server stops the agent.** The relay answers `410` with code `removed` when the
   platform says the server no longer exists (its certificate route answers "no such server"); the
   agent then exits 78 and systemd leaves it stopped. Every other refusal (`401`, the platform's
   certificate route failing, clock skew, `5xx`) is retried with the backoff above, so a platform or
   relay outage never strands an agent. *(Builder-check call.)*

The agent learns its relay URL from the platform: the enrolment answer gains `relayUrl`, and so does
the heartbeat answer (so agents enrolled before this change learn it after updating). The agent stores
it in its own file, `/var/lib/mcloud/agent/relay.json`, written the same way as the others, because
`state.json` stays written once at enrolment. *(Builder-check call.)*

### A request through the relay

1. The platform builds the v1 request exactly as today (all four `x-mcloud-*` headers, canonical
   string unchanged) and `POST`s an envelope to `<relay>/v1/servers/<id>/request` with
   `x-relay-secret`:

   ```json
   { "id": "<request id>", "method": "POST", "path": "/v1/containers", "headers": { "x-mcloud-...": "..." }, "body": "<base64>", "timeoutMs": 15000 }
   ```

2. The Durable Object sends it down the socket and holds the HTTP request open until the reply with
   the same `id` comes back or `timeoutMs` passes. No agent connected: `503` with a relay error code
   the platform maps to `unreachable`. Timeout: `504`, mapped to `timeout`.
3. The agent feeds the envelope through its existing handler (the same auth checks: server id,
   clock skew, nonce memory, signature), and answers

   ```json
   { "id": "<request id>", "status": 200, "body": "<base64>", "signature": "<base64url>" }
   ```

   where `signature` is ECDSA-SHA256 by its TLS key over

   ```
   mcloud-agent-reply-v1
   <server id>
   <request nonce>
   <status>
   <sha256 of the reply body as lowercase hex>
   ```

4. The relay passes the reply back unchanged. The platform verifies the signature with the pinned
   certificate's public key **before** reading the body; a bad or missing signature is the same as an
   unreachable agent and is logged. Binding the request nonce stops a recorded reply being replayed
   as the answer to another request.

The same 5 MB reply cap and the existing per-request timeouts (5 s health, 15 s default, 180 s for
pulling an image) apply. Message-size limits on Durable Object WebSockets must cover 5 MB (see
"Left to the builder").

### What changes on the platform

- `agent-transport.ts`: the HTTPS-with-pinned-CA transport is replaced by a relay transport with the
  same `AgentApi` above it. `resolveAgentTarget` no longer needs an IP: it needs the server id, the
  pinned certificate (to verify replies) and the deployment's relay URL.
- `packages/agent-protocol`: the connect and reply canonical strings, signing and verification,
  with new vectors (`vectors/relay.json`) read by the Go tests, the same way as heartbeat.
- New env: `SERVER_AGENT_RELAY_URL`, `SERVER_AGENT_RELAY_SECRET` (both runtime, both in
  `docs/environment.md`; the secret never in a client bundle).
- `agent-contract.test.ts` keeps running the real client against the Go contract agent, now through
  an in-process stand-in for the relay.
- Liveness stays heartbeat plus health check (`heartbeat-logic.ts`). A "connected to the relay"
  signal is not required: a health check through the relay already fails fast (`503`, no agent
  connected) when the socket is down. *(Builder-check call.)*

### What changes in the agent

- Dials out to the relay; no longer listens on 7443. The `/v1` handler, auth checks and nonce memory
  are reused as they are, fed from the socket instead of an HTTP server.
- Signs every reply.
- Cut-over: the release that adds the relay stops listening. Enrolled agents today are reverb test
  VMs only; they move by self-update (offered in the heartbeat answer, which now also carries
  `relayUrl`). No fallback to direct connections. cloud-init, the install script and the prepared
  image stop opening or mentioning 7443; `docs/server-agent.md` "Transport" is rewritten.

### Own servers

- **Data.** `servers` gains `kind text not null default 'cloud'` with a check `kind in ('cloud',
  'own')`. `backend` keeps meaning "which deployment manages this row", so reverb as an own server
  enrolled with production has `backend = 'upcloud'`, `kind = 'own'`. For own servers the platform
  generates the id that the rest of the code reads from `upcloud_uuid` (a random uuid), so the agent
  protocol, enrolment (`enrol_server_agent` returns it) and the panel routes stay keyed the same way.
  The reconciler and everything that calls UpCloud skip `kind = 'own'`.
- **Adding one.** A platform-admin-only page, **Add your own server**, in an org's Servers area: a
  name, then it creates the row and a one-time enrolment token (the existing 24-hour, single-use
  token and `server_agent_enrolments`) and shows the install command:

  ```sh
  curl -fsSL <platform>/api/agent/install | MCLOUD_ENROL_TOKEN=<token> sh
  ```

  The install script is the existing one; it needs a mode that does **not** wipe or replace an
  existing Docker setup on a machine that already runs things (reverb does), and it must not
  install Docker if Docker is present. The admin write is audited (`recordAudit()`).
- **Panel.** For `kind = 'own'`: no power actions, no billing, no rename or resize, no delete of the
  machine. "Delete" becomes **Remove from mcloud**: it forgets the row and the pinned certificate;
  the agent on the box then fails to connect and stops (exit 78) until reinstalled. Machine facts
  (hostname, CPU, memory, OS, IP) come from the agent's health or stats rather than UpCloud; the
  agent adds the fields it needs under `/v1` (adding fields is allowed by the versioning rule).
  The server state is "online" when the agent has sent a heartbeat in the last 3 minutes (the
  existing liveness window) and "offline" otherwise; there is no UpCloud state to fall back on.
- **Protected containers.** The agent refuses `stop`, `restart` and `DELETE` with `409 conflict`
  ("This container keeps the server running and can't be changed from the panel.") for:
  - any container Docker Swarm manages (label `com.docker.swarm.service.name`): this covers Dokploy,
    its Postgres and staging's `mcloud-web` on reverb, whose names change on every redeploy;
  - any container whose name is in `protected` in the agent's `config.json`.

  `GET /v1/containers` marks them `"protected": true` and the panel shows a lock and hides the
  actions for them. Logs stay readable (owners and admins only, as today).

  Checked on reverb (2026-12-03): Docker is in Swarm mode and every running container is a Swarm
  task (`mcloud-web-ptgklp`, `dokploy`, `dokploy-postgres`), so the Swarm rule covers all of them,
  and anything Dokploy deploys later. There is no separate Traefik container. cloudflared and the
  reverb-upcloud stand-in are systemd services and the test VMs are LXD, so none of them are visible
  to the agent at all. The `protected` list is for containers started outside Swarm; it is edited by
  hand in `config.json` on the box (the install script keeps it across a reinstall), and has no
  platform-side setting. *(Builder-check call.)*
- **Who can act.** The normal panel rules, unchanged: every member of the org can read, owners and
  admins can change things and read logs. No extra platform-admin check for `kind = 'own'` (only
  *adding* one is platform-admin only for now). Reverb goes in the `spiritb` org, where Bentley is
  the only owner or admin; that is what keeps reverb safe, so adding anyone to that org as owner or
  admin gives them reverb's containers too. *(Decided by Bentley.)*
- **Which deployment.** Reverb enrols with **production**. Staging stays as it is, managing reverb's
  test VMs (through `relay-staging` once those agents update).

## Rollout

`mcloud.co.ke` is a Cloudflare zone (nameservers `arely`/`reese.ns.cloudflare.com`), so
`relay.mcloud.co.ke` and `relay-staging.mcloud.co.ke` are Worker custom domains in the same account.
The staging relay calls staging's certificate route through `staging.mcloud.co.ke`; check that no
Cloudflare Access policy sits in front of `/api/agent/*` there.

`AGENT_RELEASE` is one pin shared by both deployments. The relay release must not be pinned while
production installs agents and has no relay: pin it only after the production relay is live, or
while `SERVER_AGENT_INSTALL` is off on production. *(Builder-check call.)*

1. Relay Worker deployed for staging; reverb test VMs updated; staging panel verified end to end.
2. Relay Worker for production; own servers and Add your own server shipped; reverb's host enrolled
   with production; protected containers checked by trying to stop Dokploy from the panel (must be
   refused).
3. `docs/server-agent.md` updated in the same change as each step; a test run written up under
   `docs/test-runs/`.

## Decided

- Approach A (Cloudflare Worker plus Durable Objects), every server through it, no direct fallback.
- Replies signed by the agent's pinned key and verified by the platform.
- Own servers as `kind = 'own'`; adding one is platform-admin only for now; acting on one follows
  the normal org rules; reverb in `spiritb`, enrolled with production.
- Protected containers: Swarm-managed plus a `protected` list in the agent's config.

## Left to the builder

- Where the Worker lives in the repo (`apps/agent-relay` as a workspace, or `tools/agent-relay`),
  and how it is deployed (wrangler from CI or by hand), consistent with turbo's strict env mode.
- The route kind for `/api/agent/relay/cert` (it is secret-gated like `partner`, but not a partner);
  `scripts/route-kinds.mjs` must accept it.
- The WebSocket client in Go, and whether to frame large bodies across several messages if a single
  Durable Object WebSocket message cannot carry 5 MB.
- Whether the relay caches the pinned certificate and for how long; Reinstall agent changes it, so a
  cached certificate must be dropped when a connect fails with it.
- Error codes between relay and platform beyond `unreachable` and `timeout`.
