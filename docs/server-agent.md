# Server agent

The panel on a server's page (apps, domains, firewall) does not SSH into customers' machines. Each
server runs a small **agent**. The agent dials out to a relay and the platform sends it signed
requests through that relay, so no server needs an open port. This page is the contract between the
two. Change it together with `apps/web/lib/server-agent/`.

## Status

| Piece | State |
|---|---|
| The contract (this page), v1 | Draft. Health, stats, containers, heartbeat and update have been used by a real agent; apps, domains and firewall are still untested. The relay changed how the bytes travel, not the contract. |
| Platform side: client, request signing, validation, panel UI | Built. `apps/web/lib/server-agent/`, `apps/web/app/(merchant)/org/[orgSlug]/servers/[uuid]/` (its own shell, outside the org's `(org)` group) |
| Shared contract package | Built. `packages/agent-protocol` (types, signing, validation, features, heartbeat, update offers), used by the platform; its `vectors/*.json` are read by the Go agent's tests |
| In-memory mock agent | Built. `SERVER_AGENT_MODE=mock` |
| The relay | Built, not deployed. A Cloudflare Worker plus one Durable Object per server (`tools/agent-relay`); the platform transport is `apps/web/lib/server-agent/agent-transport.ts` and the in-process stand-in used by tests is `relay-standin.ts`. Rollout (Worker deployed for staging and production, secrets set, agents updated) is the next, manual step. See [Transport](#transport). |
| Reply signing, protected containers, machine facts in health | Built, not deployed. See [Authentication](#authentication), [Containers](#containers) and [Health and stats](#health-and-stats). |
| Own servers | Built, on staging. `servers.kind = 'own'`, Add your own server (org owners and admins, a per-org limit), Remove from mcloud. See [Own servers](#own-servers). |
| The real agent | Built in Go (`tools/server-agent`, standard library plus `github.com/coder/websocket`): health, stats and containers. It dials out to the relay (`tools/agent-relay`) and listens on no port. The relay build is not deployed yet; agents already on servers are the older, direct-HTTPS version until they update. `GET /v1/apps` returns an empty list. Domains and firewall answer `404`. About 8 MB, about 13.5 MB of memory on a VM. |
| Enrolment and install through cloud-init | Built. See [Enrolment](#enrolment) and [Install](#install-on-a-new-server). Off until a release is pinned and the environment is set. The [prepared image](#prepared-image) enrols 41 s after create on reverb. |
| Heartbeat, Reinstall agent | Built. See [Heartbeat](#heartbeat) and [Enrolment](#enrolment). |
| Apps catalogue, domains, firewall | **Not built** (agent side). The panel hides those tabs for an agent that does not list them in `features`. |
| Agent self-update | Built. `POST /v1/update` with a platform-pinned hash, automatic rollback by `agent-preflight.sh`. See [Self-update](#self-update). |
| Release automation | semantic-release: pre-releases on `staging`, releases on `main`, a pin pull request for each. See [Release process](#release-process). |

The panel is per server. A server shows the panel when its agent has enrolled. While the one-time
token is still valid and the agent has not enrolled, the overview keeps its usual layout with empty
values, says "Give us a moment to install the panel agent" with a Refresh button, and refreshes itself
every 5 seconds for 5 minutes (`installing-agent.tsx`). Otherwise (older servers, non-Debian
images, an expired token) it shows "The panel isn't available for this server" only when the
platform can install agents (`agentInstallConfig` is not null) or in mock mode; with install switched
off it shows nothing, so existing servers look as they did before the agent (`showUnavailableNotice`). Tabs follow the agent's `features` (see Health). In mock mode every
server has the full panel.

## How the pieces fit

```
 browser ──► apps/web page or server action          (session, org membership, owner/admin)
                  │
                  │  validate input (agent-logic.ts), then a signed v1 request in an envelope
                  ▼
            relay Worker (Cloudflare) + one Durable Object per server, holding the agent's socket
                  │  down the WebSocket the agent opened (the agent dials out; no inbound port)
                  ▼
            server agent  on the customer's server   (checks the signature, acts, signs its reply)
                  │
                  ├── Docker      containers, images, logs
                  ├── mcloud-proxy  (Caddy)  domains and HTTPS on 80 and 443
                  └── firewall    default deny, rules from the panel
```

UpCloud stays the source of truth for the machine itself (create, start, stop, delete, IP). The
agent is the source of truth for what runs *on* it. The agent can only be reached while the
server is running and connected to the relay, so the panel shows a "start the server" or "isn't
answering" message otherwise. An [own server](#own-servers) has no UpCloud record at all.

## Transport

The agent opens an outbound WebSocket to the relay and the platform reaches it through that. The v1
requests, signatures, JSON and errors below are unchanged; only how the bytes travel is described here.
The relay's own README (`tools/agent-relay/README.md`) has the wire detail.

```
panel ──POST /v1/servers/<id>/request, x-relay-secret──► relay Worker ──► Durable Object "<id>"
                                                                           │ the agent's WebSocket
agent ──wss GET /v1/connect (signed with its TLS key)───────────────────────┘
```

- **The relay.** One Worker per platform deployment (`relay.mcloud.co.ke` for production,
  `relay-staging.mcloud.co.ke` for staging), with one SQLite-backed Durable Object per server, named
  by the server's id. It runs on the Workers Free plan and uses the WebSocket Hibernation API, so an
  idle connected agent costs nothing. It only checks who connects; it never reads or changes the v1
  payload.
- **Agent connects.** `GET /v1/connect` (WebSocket upgrade) with `x-mcloud-server`,
  `x-mcloud-agent-timestamp` and `x-mcloud-agent-signature`: base64url ASN.1 ECDSA-SHA256 by the
  agent's **TLS key** over `mcloud-agent-connect-v1\n<server id>\n<timestamp>`, timestamp within 60
  seconds. The Worker refuses a bad timestamp or a signature that is not well-formed DER before any
  Durable Object is touched. The object checks it against the certificate pinned at enrolment, fetched
  from the platform at `GET /api/agent/relay/cert?server=<id>` (sent with `x-relay-secret`; route kind
  `relay`, `requireRelaySecret()`) and cached with its fetch time. For 5 minutes a cached certificate
  is used without asking; after that the platform is asked again, and its new certificate replaces the
  cache, `404 removed` drops it (the agent gets `410`), and any other answer keeps the stale one, so an
  outage never strands an agent. When a connect fails against the cache (Reinstall agent pins a new
  certificate) it is fetched again, at most once every 5 s per server. A connect signature is accepted
  once; replaying it is refused. A newer connection for a server replaces the older socket.

  | Answer | When |
  |---|---|
  | `101` | Connected. |
  | `401 unauthorized` | Bad timestamp or signature, server not enrolled, or the platform's cert route failing. The agent retries. |
  | `410 removed` | The cert route said `404 removed` (the server no longer exists). The agent **exits 78** and systemd leaves it stopped. |
  | `400`, `426` | Not a uuid; not a WebSocket upgrade. |

  The cert route answers `404 {code:'removed'}` when there is no row on this backend or a cloud server
  is `gone` (an own server is removed only by deleting its row, never by its lifecycle),
  `409 {code:'not_enrolled'}` for one with no pinned certificate, `401` for a bad relay secret and `500`
  on a database failure (`certAnswerFor` in `lib/server-agent/enrolment-logic.ts`).
- **Agent reconnects.** Everything except `410 removed` is retried with backoff from 1 s doubling to
  60 s (with jitter), so a platform or relay outage never strands an agent. A keep-alive
  `{"type":"ping"}` goes every 60 s; the relay answers it without waking the object, and an agent whose
  socket has gone silent reconnects. The HTTPS [heartbeat](#heartbeat) stays as it was. Each request
  the agent runs has a deadline: its `timeoutMs` (capped at 180 s, 15 s when unset) plus 5 s, after
  which nobody waits for the reply and its context is cancelled.
- **Where the agent learns the relay URL.** From the platform: the enrolment answer and every
  heartbeat answer carry `relayUrl` (`SERVER_AGENT_RELAY_URL`: an `https` origin with no path, query
  or hash; left out when unset or not that). The
  agent keeps it in `/var/lib/mcloud/agent/relay.json`, so agents enrolled before the relay learn it
  from their first heartbeat after updating. An agent with no relay URL does not connect.
- **A request.** The platform builds the v1 request exactly as before (all four `x-mcloud-*` headers)
  and posts an envelope `{ id, method, path, headers, body (base64), timeoutMs }` to
  `<relay>/v1/servers/<id>/request` with `x-relay-secret` (`SERVER_AGENT_RELAY_SECRET`). The object
  sends it down the socket and holds the HTTP request open until the agent's reply with the same `id`
  arrives or `timeoutMs` passes (capped at 180 s). The agent answers
  `{ id, status, body (base64), signature }`. The relay passes it back unchanged.

  | Relay answer | Platform maps it to |
  |---|---|
  | `200` + reply | The agent's answer, once its signature verifies |
  | `503 no_agent` (none connected, or the socket closed mid-request) | `unreachable` |
  | `504 timeout` | `timeout` |
  | `401 unauthorized` (the relay refused the platform's secret) | `not_configured`, and the server logs it |
  | `400`, `409 duplicate_id`, `413 too_large`, `502 reply_too_large` or `bad_reply` | `unreachable`, logged |
- **Sizes.** The envelope is at most 1.5 MB. Replies are capped at 5 MB on the platform side. The
  platform refuses a request whose JSON body is over 512 KB before sending it (`invalid`, with a message
  the customer can act on), so the relay's frame to the agent stays under 1 MiB; the agent caps request
  bodies at 1 MB. A reply frame over 512 KB is split into chunks
  (`{type:'chunk',id,seq,last,data}`); the relay joins them (the concatenated decoded data is the
  JSON of the reply) and answers the platform with the whole reply, or `502 bad_reply` when the chunks
  are malformed. One WebSocket message from the agent is at most
  1 MiB.
- **Timeouts on the platform side:** 15 s by default, 5 s for the health check the panel pages wait on,
  180 s for installing an app or running an image (the image may need to download). The platform
  waits 2 s longer than the envelope's `timeoutMs`, so the relay's own `504` arrives first.
- **Plain HTTP** is accepted for the relay URL only on loopback addresses (tests and local dev).
- **Configuration.** The platform reads `SERVER_AGENT_RELAY_URL` and `SERVER_AGENT_RELAY_SECRET`
  ([environment.md](environment.md)). The Worker has `PLATFORM_ORIGIN` (a var in `wrangler.jsonc`) and
  `RELAY_SECRET` (a secret, the same value as the platform's `SERVER_AGENT_RELAY_SECRET`). One relay
  deployment serves one platform deployment, each with its own secret. Deploy steps are in the relay's
  README.

## Authentication

Every request carries a signature made with the **platform's Ed25519 private key**. The agent is
given the matching public key when the server is created and refuses anything it cannot verify.
One platform key serves all servers; nothing secret is stored per server.

The relay checks only who connects (above); it cannot sign for an agent, and every signature below
is checked by the agent or the platform themselves, not by the relay.

Headers on every request:

| Header | Value |
|---|---|
| `x-mcloud-server` | The server's UpCloud uuid. The agent compares it with its own. |
| `x-mcloud-timestamp` | Unix seconds. |
| `x-mcloud-nonce` | 16 to 64 letters and digits, new for every request. |
| `x-mcloud-signature` | base64url Ed25519 signature of the canonical string below. |

The canonical string is these seven lines joined by `\n`, with no trailing newline:

```
mcloud-agent-v1
<server uuid>
<timestamp>
<nonce>
<METHOD in capitals>
<path and query string exactly as sent, e.g. /v1/containers/app/logs?tail=200>
<sha256 of the raw request body as lowercase hex; of the empty string when there is no body>
```

The agent must:

1. Refuse the request unless `x-mcloud-server` is its own uuid. This stops a request meant for one
   server from being replayed against another.
2. Refuse timestamps more than **60 seconds** from its clock, in either direction.
3. Remember the nonces it saw inside that window and refuse repeats. This stops replays.
4. Verify the signature against every public key it trusts (more than one allows key rotation).
5. Answer `401` with `unauthorized` for all of the above, without saying which check failed.

**Replies are signed too.** Because a relay sits in the middle, the agent signs every reply with its
**TLS key** (ECDSA P-256, the key whose certificate the platform pinned at enrolment): base64url ASN.1
ECDSA-SHA256 over these five lines joined by `\n`:

```
mcloud-agent-reply-v1
<server id>
<request nonce>
<status>
<sha256 of the reply body as lowercase hex>
```

The platform verifies it against the pinned certificate **before** it reads the body. A bad or
missing signature is treated as an unreachable agent and logged, so the relay cannot forge or alter an
answer, and binding the request's nonce stops a recorded reply being replayed as the answer to another
request. The nonce is the request's single `x-mcloud-nonce` header value. A request whose header names
collide case-insensitively (two `x-mcloud-nonce` spellings) is refused, and the reply to it is signed
over an empty nonce. Code and vectors: `packages/agent-protocol/src/relay.ts`, `vectors/relay.json`.

**`unauthorized` from an agent does not prove the request did not run.** A relay (or anything on the
path) can drop an agent's success reply and replay the request, and the agent then answers a genuine,
signed `401` because it has seen the nonce. So the panel never retries a create blindly on
`unauthorized`; it shows the error and lets the person look at the list again.

`verifyAgentRequest()` in `agent-signing.ts` is a working reference verifier (it does 1, 2 and 4;
nonce memory is the agent's job). The tests sign with one implementation and verify with the other,
so a fake agent such as Reverb's can reuse it directly.

### Platform key

`SERVER_AGENT_SIGNING_KEY` holds the private key as base64 PKCS#8 DER. Generate a pair like this,
put the first line in the environment and bake the public key into the agent image:

```sh
node -e "const c=require('crypto');const k=c.generateKeyPairSync('ed25519');console.log('SERVER_AGENT_SIGNING_KEY='+k.privateKey.export({type:'pkcs8',format:'der'}).toString('base64'));console.log(k.publicKey.export({type:'spki',format:'pem'}))"
```

Anyone holding this key can drive every agent, so it is a production secret like
`SUPABASE_SERVICE_ROLE_KEY`: runtime only, never in a client bundle, never logged.

## Errors

Any non-2xx answer carries:

```json
{ "error": { "code": "conflict", "message": "Port 8080 is already used by \"web\"." } }
```

`code` is one of `unauthorized`, `not_found`, `invalid`, `conflict`, `docker_unavailable`,
`internal`. Anything else is treated as `internal`. `message` is shown to the person (capped at 300
characters), so write it for a customer, not for a log. Never put secrets, paths or stack traces in it.

| Status | Usual code |
|---|---|
| 400, 422 | `invalid` |
| 401, 403 | `unauthorized` |
| 404 | `not_found` |
| 409 | `conflict` |
| 503 | `docker_unavailable` |
| 5xx | `internal` |

The platform adds its own codes for failures that never reach the agent: `not_configured`,
`unreachable` and `timeout`. Relay failures map as in [Transport](#transport); a reply with a bad
signature is `unreachable`.

## Endpoints (v1)

All paths start with `/v1`. Lists are wrapped in an object so fields can be added later. Types are in
[`types.ts`](../apps/web/lib/server-agent/types.ts).

### Health and stats

`GET /v1/health`

```json
{ "version": "1.0.0", "uptimeSeconds": 12345, "docker": { "installed": true, "running": true, "version": "27.0.0" }, "features": ["stats", "containers"],
  "machine": { "hostname": "reverb", "os": "Ubuntu 24.04.1 LTS", "cores": 8, "memoryBytes": 16777216000, "ip": "192.168.1.20" } }
```

`machine` is what the host is: `os.Hostname`, `/etc/os-release` `PRETTY_NAME` (else the Go OS name),
the CPU count, `/proc/meminfo` `MemTotal`, and `ip`, the first global IPv4 that is not on loopback or
a Docker interface (left out when there is none; private addresses count). The panel shows these for
own servers, which have no UpCloud record. Agents before it leave `machine` out.

`features` lists what this agent can do: `stats`, `containers`, `update` (see Self-update), and
later `apps`, `domains`, `firewall`. The panel shows only the tabs whose feature is listed, so an older agent never sees a
tab that would fail. A health answer without `features` is read as none.

`GET /v1/stats`: percentages are 0 to 100; `history` is one sample per minute, oldest first, 30 samples.

```json
{
  "cpu": { "percent": 18, "cores": 2 },
  "memory": { "usedBytes": 1717986918, "totalBytes": 4294967296 },
  "disk": { "usedBytes": 33285996544, "totalBytes": 85899345920 },
  "network": { "outBytesMonth": 4509715660 },
  "history": { "cpu": [12, 14, 18], "memory": [38, 39, 40] }
}
```

### Containers

`GET /v1/containers` returns `{ "containers": [...] }`. Each container:

```json
{
  "id": "c-1", "name": "storefront", "image": "node:22-alpine",
  "state": "running", "status": "Up 3 hours",
  "ports": [{ "host": 3000, "container": 3000, "protocol": "tcp" }],
  "cpuPercent": 6, "memoryBytes": 327155712, "restartCount": 0, "app": "postgres", "protected": true
}
```

`state` is `running`, `restarting`, `exited`, `paused` or `created`. `app` is present when the
container was installed from the catalogue. `protected` is present and `true` for a
[protected container](#protected-containers); the panel shows a lock and hides its actions.

`cpuPercent` and `memoryBytes` are for running containers only. The Go agent keeps each running
container's last CPU reading, so a list answers at once: the first list after the agent starts
(or after a container is created) waits the second or two Docker needs for a real CPU sample, and
later lists ask Docker for a one-shot reading and divide by the time since the kept one. Two lists
less than 2 seconds apart repeat the earlier percentage. A container that restarted in between
shows `0` CPU until the next list.

| Request | Does | Answer |
|---|---|---|
| `POST /v1/containers` `{ "image", "name"?, "ports": [{ "host", "container" }], "env": { } }` | Pull and run an image | `{ "container": {...} }` |
| `POST /v1/containers/{name}/start` | Start | `204` |
| `POST /v1/containers/{name}/stop` | Stop | `204` |
| `POST /v1/containers/{name}/restart` | Restart | `204` |
| `DELETE /v1/containers/{name}` | Stop and remove the container | `204` |
| `GET /v1/containers/{name}/logs?tail=200` | Last lines of output | `{ "lines": ["..."] }` |

Rules the agent enforces (the platform checks them first, but must not be the only line of defence):

- `image` is a plain image reference. No flags, no shell. The agent runs `docker` with an argument
  list, never through a shell string.
- Names match `^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$`. A taken name is `409`.
- Host ports 22, 80, 443 and 7443 are reserved (`400 invalid`). 7443 was the agent's own port before
  the relay and stays reserved so no container takes it; the agent now listens on nothing. A port
  already published by another container is `409`.
- No privileged mode, no host networking, no host path mounts, no extra capabilities. The v1 request
  has no field for any of these on purpose.
- `DELETE` refuses with `409` while a domain still sends visitors to the container.
- `stop`, `restart` and `DELETE` refuse a [protected container](#protected-containers) with `409`.
- Removing keeps an app's data directory (below). Only what was written inside the container is lost.

### Protected containers

Some containers keep the server itself running (on reverb: Dokploy, its Postgres, staging). The agent
refuses `stop`, `restart`, `DELETE` and logs for a container that is either:

- **Swarm-managed**: it has the label `com.docker.swarm.service.name`. Swarm names change on every
  redeploy, so the label is what counts, and it covers whatever Dokploy deploys later; or
- **named in `protected`** in the agent's `/var/lib/mcloud/agent/config.json`, for containers started
  outside Swarm:

  ```json
  { "platformUrl": "https://mcloud.co.ke", "enrolToken": "…", "protected": ["my-database"] }
  ```

The check is made through Docker inspect, whatever the caller used to address the container (a name,
an id or an id prefix), and the agent then acts on the full id it inspected, so the check and the
action cannot resolve to different containers. If inspect fails, the change is refused. The answer is
`409 conflict` with exactly `This container keeps the server running and can't be changed from the
panel.` Logs are refused too, because they can hold secrets: `409 conflict` with `This container keeps
the server running, and its logs can hold secrets, so they aren't shown in the panel.` `start` still
works. The list is edited by hand on the machine; there is no
platform-side setting.

The `protected` list is read **when the agent starts**: edit `config.json`, then
`systemctl restart mcloud-agent`. The install script keeps the list across a reinstall (it keeps
only a list of plain quoted names and drops anything else).

### Apps (the catalogue)

The recipes live in the agent, so a new app needs an agent release, not a platform deploy.

`GET /v1/apps`

```json
{ "apps": [{ "id": "postgres", "name": "PostgreSQL", "description": "Relational database.", "category": "database", "installed": true, "containerName": "postgres" }] }
```

`category` is `web`, `database`, `app` or `tool`. The platform maps `id` to a logo; an id it does
not know gets the Docker mark, so adding a recipe never breaks the page.

`POST /v1/apps/{id}/install` returns `{ "container": {...} }`. Installing twice is `409`.

A recipe is an image, a default port, a data directory at `/var/lib/mcloud/apps/<id>/` and, where the
app needs one, **secrets the agent generates itself** (a database password, an encryption key). Those
are written to `/var/lib/mcloud/apps/<id>/.env` with mode `0600` and are never returned by any
endpoint, so they never pass through the platform. The panel tells people where to find them.

### Domains

The agent runs a Caddy container (`mcloud-proxy`) on ports 80 and 443 and keeps its routes in step
with this list. HTTPS certificates come from ACME HTTP-01, so port 80 has to stay reachable.

`GET /v1/domains` returns `{ "domains": [...] }`:

```json
{
  "domain": "shop.example.co.ke",
  "target": { "container": "storefront", "port": 3000 },
  "dns": { "status": "ok", "expectedIp": "203.0.113.24", "foundIps": ["203.0.113.24"] },
  "https": { "status": "active", "expiresAt": "2027-01-29T08:00:00Z" }
}
```

- `dns.status`: `ok` (the domain resolves to this server), `pending` (it does not resolve yet, normal
  just after adding it), `mismatch` (it resolves somewhere else; `foundIps` says where).
- `https.status`: `active`, `pending` (waiting for DNS or for the first certificate) or `failed`
  (`https.error` says why, written for a customer).

| Request | Does | Answer |
|---|---|---|
| `POST /v1/domains` `{ "domain", "target": { "container", "port" } }` | Add a route. The agent normalises and re-validates the name. | `{ "domain": {...} }` |
| `POST /v1/domains/{domain}/check` | Look up DNS and retry the certificate now | `{ "domain": {...} }` |
| `DELETE /v1/domains/{domain}` | Remove the route and stop renewing | `204` |

Duplicate domain: `409`. Unknown container: `404`. The agent also re-checks periodically on its own.

### Firewall

Default policy is deny. The agent owns the rule set (nftables or ufw, its choice) and re-applies it
at boot.

`GET /v1/firewall`

```json
{ "defaultPolicy": "deny", "rules": [
  { "id": "r-ssh", "port": 22, "protocol": "tcp", "source": "anywhere", "label": "SSH" }
] }
```

`source` is `anywhere`, an IPv4 address or an IPv4 range. IPv6 is not in v1.

| Request | Does | Answer |
|---|---|---|
| `POST /v1/firewall/rules` `{ "port", "protocol": "tcp" or "udp", "source" }` | Open a port | `{ "rule": {...} }` |
| `DELETE /v1/firewall/rules/{id}` | Close it | `204` |

Rules marked `locked` are the ones the agent needs to keep working; they cannot be removed (`400
invalid`) and cannot be added by hand. Today there are none inbound: the agent dials out and needs no
open port. An identical rule is `409`. The agent should refuse a change that would close SSH without
the caller having confirmed it; the panel already warns before removing any rule. (The firewall is
not built on the agent yet.)

## Heartbeat

Once enrolled, the agent posts its status to the platform every 60 seconds, so the platform knows it
is alive even when its relay socket is down (a network problem, a relay outage). The heartbeat goes
straight to the platform over HTTPS, not through the relay.

`POST <platform>/api/agent/heartbeat`, body (at most 4 KB):

```json
{ "serverUuid": "…", "version": "0.3.0", "uptimeSeconds": 3600, "docker": { "running": true } }
```

Headers: `x-mcloud-agent-timestamp` (unix seconds) and `x-mcloud-agent-signature`, the base64url
ASN.1 ECDSA-SHA256 signature by the agent's **TLS key** of these four lines joined by `\n`:

```
mcloud-agent-heartbeat-v1
<server uuid>
<timestamp>
<sha256 of the raw body as lowercase hex>
```

The platform verifies it with the public key of the certificate it pinned at enrolment, refuses
timestamps more than 60 seconds off, and records `servers.agent_last_seen_at` and `agent_version`.
Any failure is the same `401`. A replay inside the window only refreshes "last seen", so nonces are
not tracked. The answer carries `relayUrl` (and update offers), so an agent that has not got a relay URL
yet learns it here. Code: `packages/agent-protocol/src/heartbeat.ts` (platform) and
`tools/server-agent/internal/heartbeat` (agent); the shared vector is `vectors/heartbeat.json`. The
agent logs a failing heartbeat at most once every 10 minutes and refuses redirects.

The panel combines it with its own health check (`heartbeat-logic.ts`): the server is stopped; the
agent answered (ok); it checked in within 3 minutes but could not be reached (`unreachable`: the agent is
running but not connected to the relay); or it has not checked in (`silent`). The health check goes
through the relay, so `unreachable` means "no agent connected", not a firewall problem.

## Self-update

`POST /v1/update` `{ "version", "url", "sha256" }`, signed like every request, answers `202` and the
agent restarts a second later. The agent refuses a non-`https` URL or a redirect to one, a hash that
is not 64 lowercase hex (`400 invalid`), a version that is not newer than its own (`409 conflict`),
and a download over 50 MB or with another hash (`502 internal`, "Couldn't download the agent
update."). In every refusal the installed binary is untouched.

It downloads to `mcloud-agent.new` next to the binary (`/var/lib/mcloud/bin`, which the agent's own
user owns), checks the hash, renames the current binary
to `mcloud-agent.previous`, renames the new one into place and writes
`/var/lib/mcloud/agent/update-pending`. The platform is the only source of `url` and `sha256`
(`AGENT_RELEASE`), so a tampered release asset is refused.

**Rollback.** The unit runs `/usr/local/lib/mcloud/agent-preflight.sh` before every start
(`ExecStartPre`). While `update-pending` exists it counts starts; on the fourth start that never became
healthy it puts `mcloud-agent.previous` back. A new agent that has run for 30 seconds removes the marker.
No platform involvement is needed. While `update-pending` exists the agent exits with 1 instead of 78
on a configuration error, so systemd keeps restarting it and the rollback still happens.

The script appends the rolled-back binary's sha256 to `update-rejected`; the agent then refuses that
release, from an offer or from `POST /v1/update` (`409`), so a broken pinned release cannot crash,
roll back and be re-offered in a loop. Reinstall agent wipes the state directory, which clears the
list. Only one update runs at a time (`409` "already in progress").

The agent lists `update` in `features` only when the preflight script is installed (servers installed
by cloud-init, the install script or the prepared image from 0.3.0 on), so the platform never offers
an update that could not be rolled back.

## What the panel does with it

- **Reading** is open to every member of the org (the same rule as the server list).
- **Changing** things, and reading **logs** (they can hold secrets), is for owners and admins.
- Every change is a server action that checks, in order: the session, org membership, that the
  server belongs to the org, owner/admin. Then it re-validates the input and signs the request.
  `actions-auth.test.ts` fails if an action skips `runPanelAction`.
- Each server page authorizes itself (`loadServerPanel`). It does not rely on the layout.
- Actions only run while the server is `started`.
- **Sections and sample data.** The panel has its own sidebar (`server-shell.tsx`). Which sections it shows,
  and whether each is `live` (the agent backs it) or `sample`, comes from `panelSources()` in
  `apps/web/lib/server-agent/panel-gate.ts`, computed once in `loadServerPanel` so the sidebar and every page agree.
  Sample sections (Metrics, Logs, Console, Backups, rename and resize; Domains and Firewall until the agent has
  those features) run on `apps/web/lib/server-samples.ts` or the mock agent, carry a "Sample" badge and a notice,
  and have every change switched off. They appear only in a preview (reverb or `SERVER_AGENT_MODE=mock`), never
  on the live site, where the panel shows only what the agent backs. When the agent gains a feature, its
  section turns live on its own; replace the sample loader on that page with the agent call.

## Not in v1

No terminal, no file manager, no backups, no "deploy from Git", no apps that need two containers
(WordPress needs a database next to it), no volume management, no IPv6 rules, no per-container
resource limits, no metrics older than 30 minutes, no direct (non-relay) connection to an agent. The design had tabs for Files, Backups and
Settings; they are left out until something sits behind them.

## Enrolment

The platform has to learn, for each server, which certificate its agent presents, and the agent has
to learn the platform's public keys. This is built as a one-time token.

1. Creating a server (`POST /api/org/[orgSlug]/servers`) mints a random token and stores only its
   SHA-256 in `server_agent_enrolments`, valid for **24 hours** and single use. The token goes to
   the server in cloud-init, in `/var/lib/mcloud/agent/config.json` (mode 0600) with the platform
   URL.
2. On first boot the agent generates its self-signed certificate (ECDSA P-256; the platform pins it
   and uses it to verify the agent's connect, heartbeats and replies) and calls
   `POST /api/agent/enrol` with `{ token, certPem, version }`. It refuses redirects (a redirect
   would re-send the token) and requires an `https` platform URL.
3. The route (kind `public`; the token is the stored identifier it must match) re-encodes the
   certificate (`normaliseCertificate`: exactly one X.509 block, no keys or chains, max 8 KB, and
   the stored text is Node's clean re-encoding) and calls the database function
   `enrol_server_agent(token_hash, cert, version)`. In one statement it consumes the token and sets
   `servers.agent_cert_pem`, `agent_enrolled_at` and `agent_version`. An unknown, used or expired
   token is `401`.
4. The answer is `{ serverUuid, publicKeys, relayUrl? }`: the server's id (the UpCloud uuid, or for
   an [own server](#own-servers) the id the platform generated) and the platform's Ed25519
   public keys (derived from `SERVER_AGENT_SIGNING_KEY`, plus any in `SERVER_AGENT_EXTRA_PUBLIC_KEYS`
   for rotation). The agent saves them in `state.json` and from then on checks signatures against
   them. `relayUrl` is `SERVER_AGENT_RELAY_URL` when set; the agent saves it in `relay.json` and
   connects to it.
5. `resolveAgentTarget()` returns the relay URL, the relay secret and the pinned certificate
   (`certPem`, used to verify replies) for an enrolled server. It needs no IP address.

The agent keeps its state in `/var/lib/mcloud/agent`: `tls.key` and `tls.crt`, `config.json` (platform
URL and enrolment token), `state.json` (server uuid and public keys, written once at enrolment), `relay.json` (the relay URL,
rewritten when the platform's answer changes it) and `net.json` (the month's outbound traffic counter, rewritten every minute; an older agent kept it in
`state.json`, and that value is read once as the starting point). Every write goes to a temp file
that is fsynced and renamed, then the directory is fsynced. Once `state.json` exists the agent never
enrols again, and it refuses to regenerate its certificate (the platform has pinned it). A
`state.json` that is unreadable, or lacks a uuid-shaped `serverUuid` or a non-empty list of keys, is
ignored with a logged error.

When the agent cannot run without someone fixing its files (no token and no usable `state.json`, or
the pinned certificate is gone) it exits with status 78 (EX_CONFIG). The unit has
`RestartPreventExitStatus=78`, so systemd stops instead of restarting it every 5 seconds; any other
failure is restarted.

The agent talks to Docker over `/var/run/docker.sock`. It asks the Engine's unversioned
`GET /version` and speaks API 1.41, raised to the Engine's `MinAPIVersion` (Engine 29 refuses below
1.44) and capped at its `ApiVersion`. The choice is cached and negotiated again after a socket error.
An Engine with no usable version answers `503 docker_unavailable`.

Before reading a request body the agent refuses, with the same `401` or `400` it would send anyway,
a request when it is not enrolled, when `content-length` is over 1 MB, or when the auth headers are
missing, malformed, for another server or outside the clock skew window. The signature is checked
after the body is read.

A token that was used or expired is replaced from the panel: **Reinstall agent** (owners and admins,
shown when the agent is silent, unreachable or was never installed) mints a fresh 24-hour token, stores
its hash with who asked (`server_agent_enrolments.created_by`) and shows one command to run on the
server. For an own server it is run as a normal user with sudo; on a cloud server, as root:

```sh
curl -fsSL <platform>/api/agent/install | sudo MCLOUD_ENROL_TOKEN=<token> sh
curl -fsSL <platform>/api/agent/install | MCLOUD_ENROL_TOKEN=<token> sh
```

Only the script needs root. Run without it, it prints the sudo form and stops. It also checks for
systemd and `useradd` (and apt-get, unless Docker and curl are already there) before changing anything.

`GET /api/agent/install` serves `install-script.ts`: it installs whichever of Docker and curl is missing, stops the
agent, **wipes `/var/lib/mcloud/agent`** (keeping the `protected` list from `config.json`), writes
`config.json`, creates the `mcloud-agent` user, installs the units and both copies of the pinned binary
(hash checked first; see [Running without root](#running-without-root)), removes an old
`/usr/local/bin/mcloud-agent` and starts it. The agent then enrols again and `enrol_server_agent` replaces the
pinned certificate, which is only ever possible with a valid token. The same command puts the agent on
a server created before it existed. The token is on the command line for the run, so it can end up in
the shell history; it is single use and expires in 24 hours.

The install script installs `docker.io` (with curl) only when `docker` is missing, and curl alone when
only curl is missing, so it is safe on a machine that already runs containers (whatever Docker package
it has). It opens no port and touches no firewall.

The migration is `migrations/20261128_server_agent_enrolment.sql`.

## Own servers

An **own server** is a machine the person already runs (the first is reverb, Bentley's home server). It
has no UpCloud record.

- **Data.** `servers.kind` is `'cloud'` (default) or `'own'` (`migrations/20261203_servers_kind.sql`).
  `backend` keeps meaning which deployment manages the row, so reverb enrolled with production has
  `backend = 'upcloud'`, `kind = 'own'`. For an own server the platform generates the id that the rest
  of the code reads from `upcloud_uuid` (a random uuid UpCloud has never seen), so the agent protocol,
  enrolment and the panel routes stay keyed the same way. The reconciler and everything that calls
  UpCloud skip `kind = 'own'`. Pure helpers: `apps/web/lib/own-server-logic.ts`.
- **Add your own server.** A page in an org's Servers area
  (`app/(merchant)/org/[orgSlug]/(org)/servers/own/`), for the org's **owners and admins** and for
  platform admins who are members (`canAddOwnServer`). It takes a name, creates the row and a one-time
  enrolment token (the usual 24-hour, single-use one) and shows the install command,
  `curl … /api/agent/install | sudo MCLOUD_ENROL_TOKEN=… sh`, as Reinstall agent does for own servers.
  Under the form it explains in plain words what the agent does, what it can reach and how to remove
  it (`agent-explainer.tsx`; keep it in step with [Running without root](#running-without-root)). The
  write is audited (`recordAudit()`, `server.own.add`, with the caller's role and the count before).
- **Limit.** An org may have `OWN_SERVER_LIMIT_PER_ORG` (3) own servers, counted across backends
  (`countOrgOwnServers`). It is a **placeholder**: plans are per store and there is no org plan yet, so
  the number moves into the plan tiers when servers are billed by plan. Platform admins are not held
  to it. Two adds at the same instant can each pass the check; there is no database constraint.
- **Panel differences.** No power actions, billing, rename, resize or machine delete. Machine facts
  (hostname, cores, memory, IP) come from the agent's health `machine` field, not UpCloud. State is
  **online** when the agent has sent a heartbeat within the last 3 minutes and **offline** otherwise;
  there is no UpCloud state to fall back on.
- **Remove from mcloud.** Replaces Delete, on the server's Settings page, behind a dialog that needs the
  server's name typed. It forgets the row and the pinned certificate (and the enrolment rows), then
  (best effort; a failure is logged and never fails the removal) posts `/v1/servers/<id>/disconnect` to
  the relay (`disconnectAgent()` in `lib/server-agent/index.ts`), which closes the agent's socket with
  code 4410 and forgets its cached certificate. The agent reconnects, gets `410 removed` and exits 78
  until reinstalled; if the disconnect call failed, the relay's 5-minute certificate TTL gets it there
  on its next reconnect. It does not touch the machine.
- **Who can act.** The normal panel rules: every org member can read, owners and admins can change
  things and read logs, and owners and admins can add one. Anyone made owner or admin of the
  org holding reverb can therefore act on reverb's containers, apart from the
  [protected containers](#protected-containers).
- **Which deployment.** The agent trusts the signing key of the deployment it enrolled with, so an own
  server belongs to exactly one deployment. Production and staging share a database, and rows are
  scoped by `backend`.

## Cloud servers switch

New UpCloud servers are **off** unless `MCLOUD_CLOUD_SERVERS=on` (`apps/web/lib/cloud-servers.ts`):
the Servers list and the server switcher hide Create server, `/servers/new` redirects to the list, and
`POST /api/org/:org/servers` answers `403 {code:'cloud_servers_paused'}`. Cloud servers that already
exist still list, open and can be deleted, so one that is still billed never disappears. Own servers
are unaffected.

## Running without root

Anyone who can use the Docker socket can start a privileged container and become root on the host,
so the agent never gets the socket. It runs as its own system user, `mcloud-agent` (no shell, no login,
not in the `docker` group), and reaches Docker through a small filter that runs as root.

| Path | Owner | What it is |
| --- | --- | --- |
| `/var/lib/mcloud/bin/mcloud-agent` | `mcloud-agent`, folder 0700 | The agent. Self-update replaces it here. |
| `/var/lib/mcloud/agent/` | `mcloud-agent`, 0700 | `config.json` and the update markers. |
| `/usr/local/lib/mcloud/mcloud-docker-filter` | root | The same binary, run as `mcloud-docker-filter docker-filter`. A separate copy, because the agent can rewrite its own. |
| `/usr/local/lib/mcloud/agent-preflight.sh` | root | The rollback script (runs as the agent's user). |
| `/run/mcloud/docker.sock` | root:`mcloud-agent`, 0660 | The filter's socket (`mcloud-docker-filter.socket`). |

The filter is started by systemd on first use and runs with no network and no capabilities. It
accepts connections only from root and `mcloud-agent` (checked with `SO_PEERCRED`) and passes a
request to `/var/run/docker.sock` only when it is one the agent makes:

- `GET /_ping`, `/version`, `/containers/json`, `/containers/{id}/json`, `/containers/{id}/stats`,
  `/containers/{id}/logs` (no `follow`)
- `POST /containers/{id}/start`, `/stop`, `/restart`, `DELETE /containers/{id}`
- `POST /images/create` with `fromImage` (a pull, never an import)
- `POST /containers/create`, with the body checked

API versions below 1.24 are refused, and so is any upgrade (attach, exec). A create body is decoded
with exact key names; any setting that is not on the allowlist must be empty, so `Privileged`,
`Binds`, `Mounts`, `Devices`, `CapAdd`, `SecurityOpt`, host or container network, pid, ipc, uts,
userns or cgroup namespaces, `Runtime`, `Sysctls`, `VolumesFrom` and `NetworkingConfig` are all
refused. The filter forwards a body it writes itself from the allowed keys only, so duplicate keys or
odd capitalisation can't slip a setting past it. Allowed host settings are port bindings, restart
policy, auto remove, init, memory and CPU limits, `PidsLimit`, `CapDrop`, read-only root and the
default bridge network.

A refused request gets `403` with `mcloud docker filter: <reason>`, logged in the filter's journal
(`journalctl -u mcloud-docker-filter`). The agent answers it as `502 internal`, "This server's Docker
filter refused that request." Anything new the agent does with Docker (networks and volumes for
compose apps, for example) needs the filter widened in `internal/dockerproxy` in the same change.

## Install on a new server

`apps/web/lib/server-agent/agent-cloud-init.ts` builds the cloud-config that goes in `user_data`
when a server is created. It installs `docker.io` and `curl`, writes `config.json` and the systemd
unit `mcloud-agent.service` (it must match `tools/server-agent/mcloud-agent.service`; a test checks),
downloads the pinned binary, verifies its SHA-256 and enables the service. The steps are one `&&`
chain, so a failed download or hash mismatch installs and starts nothing.

The unit is sandboxed (`NoNewPrivileges`, no capabilities, `ProtectSystem=strict`, `ProtectHome`,
`PrivateTmp`, `PrivateDevices`, kernel and cgroup protections) and runs as `mcloud-agent`; see
[Running without root](#running-without-root). Servers installed before that change keep running the
agent as root with the old unit until they are reinstalled; the unit is not part of self-update. A
new agent on an old unit still works: it uses `/var/run/docker.sock` when `MCLOUD_DOCKER_SOCKET` is not
set, and logs that it was started as root.

It is only for **Debian and Ubuntu** templates (`isAgentTemplate`); other images get no agent and no
panel. It runs only when all of these hold (`agentInstallConfig`):

- `SERVER_AGENT_INSTALL=1`
- `SERVER_AGENT_SIGNING_KEY` is set
- `SERVER_AGENT_PLATFORM_URL` is an `https` URL
- `AGENT_RELEASE.sha256` is a 64-character hex string (an empty string means install is off)

No port is opened: the cloud-config adds no firewall rule, because the agent dials out
(tests: "cloud-init opens no port 7443"). The UpCloud client passes `user_data` to the machine; `tools/reverb-upcloud` passes it through as
multipart cloud-init so the stand-in behaves the same.

## Prepared image

Installing Docker through cloud-init is most of the time a new server takes. Servers made from a
**prepared template** (Ubuntu 24.04 with Docker, the agent binary, its unit and the preflight script
already installed, the `mcloud-agent` user and the Docker filter socket set up, the agent not enabled)
skip it: cloud-init only writes `config.json` and runs
`systemctl enable --now mcloud-agent` (`agentUserData({ prepared: true })`). The template uuids are in
`SERVER_AGENT_PREPARED_TEMPLATES`. The image's agent may be older than the pinned release; it updates
itself on its first heartbeat, so the image is rebuilt for OS or Docker updates, not agent releases.

- **Reverb (staging):** `tools/reverb-upcloud/images/build-panel-image.sh` builds the LXD image
  `mcloud-ubuntu-24.04-panel`; the stand-in lists it as "Ubuntu Server 24.04 LTS with Menengai panel"
  (`e1d5b0a4-7c62-4f39-8a1e-5b9c3d7f2a04`).
- **UpCloud (production):** `tools/server-agent/images/upcloud-build-template.md`. Not built yet.

## Release process

The agent is a static Go binary (linux/amd64, `CGO_ENABLED=0`), built with
`tools/server-agent/build.sh <version>`, which fails if the binary reaches 15 MB. The version is set
at build time (`-X main.version=…`); nothing in the repo holds it. Versions and tags come only from
semantic-release, never by hand (design: `docs/superpowers/specs/2026-12-03-agent-semantic-release-design.md`).

**Two release streams in one repo.** The platform's release (`.releaserc.json`, the `release` job in
`ci.yml`, tags `v*`, from `main`) and the agent's (`tools/server-agent/.releaserc.json`, tags
`server-agent-v*`) each count only their own commits. `scripts/release/scoped-commits.mjs` wraps the
standard commit analyzer and notes generator and filters commits by the files they change: the agent
counts commits touching `tools/server-agent/` or `packages/agent-protocol/`; the platform ignores commits
that touch only those. A commit touching both counts for both. In the platform's config a breaking change
scoped `server-agent` counts as a minor release, because it breaks the agent, not the platform.

**Pre-releases on staging.** `.github/workflows/server-agent-release.yml` runs on pushes to `staging`
and `main` that touch the agent:

1. It runs `go vet` and `go test -race`, then semantic-release from `tools/server-agent`. On `staging` a
   `feat`/`fix` cuts `server-agent-vX.Y.Z-rc.N` (a GitHub pre-release); on `main` it cuts
   `server-agent-vX.Y.Z`. `build.sh` builds with that version and the release carries
   `mcloud-agent-linux-x64` and `mcloud-agent-linux-x64.sha256`, in the same run (a tag pushed by
   `GITHUB_TOKEN` would not start another workflow).
2. It opens a pull request against the same branch that pins the release in
   `apps/web/lib/server-agent/agent-cloud-init.ts` (`AGENT_RELEASE.version`, `url`, `sha256`), using
   `scripts/release/pin-agent-release.mjs`. Merge it to roll the release out: servers created from then on
   install it, and enrolled agents are offered it on their next heartbeat. The pull request is opened with
   `GITHUB_TOKEN`, so CI does not run on it by itself; `pin-agent-release.test.ts` and
   `agent-cloud-init.test.ts` cover the change.
   The repo does not let Actions create pull requests (that switch would also let them approve one), so
   today the workflow only pushes the `release/pin-server-agent-vX.Y.Z` branch and puts a link to open the
   pull request in the run's notice and summary. Open it from there; the run still passes.

Version comparison follows semver precedence on both sides (`isNewerVersion`, Go `update.Newer`, shared
cases in `vectors/update.json`): `0.5.0-rc.1` is newer than `0.4.0`, `rc.2` than `rc.1`, and `0.5.0` than any
`0.5.0-rc.N`, so staging agents move from one rc to the next and then to the release.

When `staging` merges into `main`, the staging pin (an rc) travels with it until `main`'s release cuts
`X.Y.Z` and its pin pull request is merged. Merge that pull request promptly; the rc and the release are
built from the same agent code.

`agentUserData` still refuses a non-hex hash or a URL that is not plain `https` (no backtick, `$` or `"`),
so a bad pin fails loudly instead of reaching the install script. While `sha256` is empty, install stays
off. The hash is pinned in the platform, not read from the release at install time, so a tampered release
asset is refused by the server.

**Relay rollout order.** `AGENT_RELEASE` is one pin shared by staging and production, and the agent
from the relay release only connects to a relay. Do not pin it while a deployment installs agents
(`SERVER_AGENT_INSTALL=1`) and has no relay deployed (`SERVER_AGENT_RELAY_URL` set and the Worker live).
In order:

1. **Production relay first, before merging staging into main.** `AGENT_RELEASE` and the new
   transport (the platform reaches agents only through the relay) travel with the code, so production
   must already have them on the day it deploys. Deploy the production Worker
   (`tools/agent-relay/README.md`), set its `RELAY_SECRET` with `wrangler secret put RELAY_SECRET --env
   production`, and set `SERVER_AGENT_RELAY_URL` (`https://relay.mcloud.co.ke`) and
   `SERVER_AGENT_RELAY_SECRET` (the same value) on the Vercel production project.
2. **Rate limit connects before enrolling anything in production.** In the Cloudflare dashboard add a
   rate-limiting rule on path `/v1/connect` for each relay hostname (`relay.mcloud.co.ke`,
   `relay-staging.mcloud.co.ke`); the Free plan includes one rule, so make it match both hosts. The
   Worker already refuses malformed connects without touching a Durable Object, but a well-formed
   connect with a made-up signature still costs one Durable Object request and one certificate fetch.
3. **Check production for enrolled agents before merging.** Run
   `select count(*) from servers where backend='upcloud' and agent_cert_pem is not null`. Each such
   server loses its panel when production switches to the relay, until its agent self-updates to the
   relay release (or is reinstalled); tell its owner, or update it first.
4. **Merge staging into main.**

**Rolling production back past this release.** An older deployment does not know `servers.kind`: its
reconciler can mark own servers `lifecycle='gone'` (it finds no UpCloud server for them). The relay's
cert route now treats `gone` as removed only for cloud servers, so that no longer stops their agents,
but after rolling forward set those rows back:

```sql
update servers set lifecycle = 'active', updated_at = now()
where kind = 'own' and lifecycle = 'gone';
```

## Local development

Set `SERVER_AGENT_MODE=mock`. The panel then uses `lib/server-agent/mock.ts`: an in-memory agent
with a few containers, two domains and a firewall, one set per server uuid, reset when the process
restarts. It follows this contract including the failure cases (port conflicts, duplicate domains,
locked rules), so the error handling gets exercised. Every page shows a banner saying the data is
sample data. **Never set it in production.**

To try the real client against a fake agent, serve the endpoints above, verify requests with
`verifyAgentRequest()`, sign replies with the agent's key, and put them behind `relay-standin.ts`
(an in-process stand-in for the relay Worker); point an `AgentTarget` at it. `agent-transport.test.ts`
does exactly this on a loopback port.

### Keeping the Go agent and the platform in step

The platform is TypeScript and the agent is Go, so the contract is checked from both sides:

- **Vectors.** `packages/agent-protocol/src/vectors.ts` builds signing and validation cases from the
  platform's own rules; `npm run gen:vectors -w @mcloud/agent-protocol` writes them to
  `packages/agent-protocol/vectors/*.json`. The TypeScript tests fail when the files are stale, and the
  Go tests (`internal/protocol`) read the same files, so a rule changed on one side fails the other.
- **Contract test.** `apps/web/lib/server-agent/agent-contract.test.ts` runs the platform's real client
  against `cmd/contract-agent` (the agent's real relay client, pipeline and certificate code with an
  in-memory Docker), which dials `relay-standin.ts`; replies are verified against the agent's certificate. Build it with
  `go build -o bin/contract-agent ./cmd/contract-agent` in `tools/server-agent`; without the binary the
  test skips. CI (`server-agent-go.yml`) builds it and runs the test.
- Go is not part of `turbo run`: run `go vet ./... && go test -race ./...` in `tools/server-agent`.

## Versioning

Paths carry the major version. Within `v1` the platform ignores fields it does not know, so the agent
may add fields freely; it must not rename, remove or retype one. A breaking change is `/v2`, served
next to `/v1` until no enrolled server needs `/v1`. `GET /v1/health` reports the agent's own version.
