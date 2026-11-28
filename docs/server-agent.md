# Server agent

The panel on a server's page (apps, domains, firewall) does not SSH into customers' machines. Each
server runs a small **agent**, and the platform talks to it over HTTPS with signed requests. This
page is the contract between the two. Change it together with `apps/web/lib/server-agent/`.

## Status

| Piece | State |
|---|---|
| The contract (this page), v1 | Draft. Written before any agent exists, so expect it to change once Reverb's fake agent has used it. |
| Platform side: client, request signing, validation, panel UI | Built. `apps/web/lib/server-agent/`, `apps/web/app/(merchant)/org/[orgSlug]/(org)/servers/[uuid]/` |
| In-memory mock agent | Built. `SERVER_AGENT_MODE=mock` |
| The real agent (runs on each server) | **Not built.** |
| Enrolment: how the platform learns where an agent is and which certificate it presents | **Not built.** Live mode refuses until it is. See [Enrolment](#enrolment-not-built). |

Until enrolment exists, `isPanelEnabled()` is true only in mock mode, so customers never see a panel
that cannot connect: the Apps and Domains tabs are hidden and their URLs return 404.

## How the pieces fit

```
 browser ──► apps/web page or server action          (session, org membership, owner/admin)
                  │
                  │  validate input (agent-logic.ts), then a signed HTTPS request
                  ▼
            server agent  :7443  on the customer's server   (checks the signature, then acts)
                  │
                  ├── Docker      containers, images, logs
                  ├── mcloud-proxy  (Caddy)  domains and HTTPS on 80 and 443
                  └── firewall    default deny, rules from the panel
```

UpCloud stays the source of truth for the machine itself (create, start, stop, delete, IP). The
agent is the source of truth for what runs *on* it. The agent can only be reached while the
server is running, so the panel shows a "start the server" message otherwise.

## Transport

- HTTPS on port **7443**, JSON bodies, UTF-8. Plain HTTP is accepted by the platform client only
  for loopback addresses (local fakes and tests).
- The agent presents a **self-signed certificate**. The platform stores that certificate when the
  server is enrolled and trusts exactly it for that server (`AgentTarget.caPem`). Certificate
  checks are never switched off.
- Requests and responses are capped at 5 MB on the platform side. The agent should cap request
  bodies at 1 MB.
- Timeouts on the platform side: 15 s by default, 180 s for installing an app or running an image
  (the image may need to download).

## Authentication

Every request carries a signature made with the **platform's Ed25519 private key**. The agent is
given the matching public key when the server is created and refuses anything it cannot verify.
One platform key serves all servers; nothing secret is stored per server.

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
`unreachable` and `timeout`.

## Endpoints (v1)

All paths start with `/v1`. Lists are wrapped in an object so fields can be added later. Types are in
[`types.ts`](../apps/web/lib/server-agent/types.ts).

### Health and stats

`GET /v1/health`

```json
{ "version": "1.0.0", "uptimeSeconds": 12345, "docker": { "installed": true, "running": true, "version": "27.0.0" } }
```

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
  "cpuPercent": 6, "memoryBytes": 327155712, "restartCount": 0, "app": "postgres"
}
```

`state` is `running`, `restarting`, `exited`, `paused` or `created`. `app` is present when the
container was installed from the catalogue.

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
- Host ports 22, 80, 443 and 7443 belong to the server (`400 invalid`); a port already published
  by another container is `409`.
- No privileged mode, no host networking, no host path mounts, no extra capabilities. The v1 request
  has no field for any of these on purpose.
- `DELETE` refuses with `409` while a domain still sends visitors to the container.
- Removing keeps an app's data directory (below). Only what was written inside the container is lost.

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
  { "id": "r-ssh", "port": 22, "protocol": "tcp", "source": "anywhere", "label": "SSH" },
  { "id": "r-agent", "port": 7443, "protocol": "tcp", "source": "anywhere", "label": "Mcloud server agent", "locked": true }
] }
```

`source` is `anywhere`, an IPv4 address or an IPv4 range. IPv6 is not in v1.

| Request | Does | Answer |
|---|---|---|
| `POST /v1/firewall/rules` `{ "port", "protocol": "tcp" or "udp", "source" }` | Open a port | `{ "rule": {...} }` |
| `DELETE /v1/firewall/rules/{id}` | Close it | `204` |

Rules marked `locked` (the agent's own port) cannot be removed (`400 invalid`) and cannot be added
by hand. An identical rule is `409`. The agent must not let a change lock out the agent itself, and
should refuse ones that would close SSH without the caller having confirmed it; the panel already
warns before removing any rule.

## What the panel does with it

- **Reading** is open to every member of the org (the same rule as the server list).
- **Changing** things, and reading **logs** (they can hold secrets), is for owners and admins.
- Every change is a server action that checks, in order: the session, org membership, that the
  server belongs to the org, owner/admin. Then it re-validates the input and signs the request.
  `actions-auth.test.ts` fails if an action skips `runPanelAction`.
- Each server page authorizes itself (`loadServerPanel`). It does not rely on the layout.
- Actions only run while the server is `started`.

## Not in v1

No terminal, no file manager, no backups, no "deploy from Git", no apps that need two containers
(WordPress needs a database next to it), no volume management, no IPv6 rules, no per-container
resource limits, no metrics older than 30 minutes. The design had tabs for Files, Backups and
Settings; they are left out until something sits behind them.

## Enrolment (not built)

The platform has to learn, for each server, where its agent is and which certificate to trust, and
the agent has to learn the platform's public key. Proposal:

1. Creating a server (`POST /api/org/[orgSlug]/servers`) mints a one-time enrolment token, stores
   only its hash, and passes the token and the platform's **public** key to the server in cloud-init.
2. On first boot the agent generates its certificate and calls the platform once with the token and
   the certificate's PEM. The platform checks the token, stores the certificate against the server
   and marks it enrolled.
3. From then on `resolveAgentTarget()` returns `{ baseUrl: https://<public ip>:7443, caPem }`.

That needs a migration (`servers.agent_cert_pem`, `servers.agent_enrolled_at`, a token table), an
enrolment route (kind `public`, with the token as the stored identifier it must match), and a change
to server creation. Flip `isPanelEnabled()` when it lands.

Open questions:

- **Servers behind NAT.** A home server (Reverb) cannot accept inbound connections from the platform.
  Options: a tunnel in front of the agent, or an agent that dials out and holds a connection the
  platform sends commands down. The second changes the transport section of this page.
- **Trust on first use** instead of the token, if enrolment is wanted before cloud-init changes: the
  platform would pin whatever certificate it sees first. Simpler, weaker.
- Whether the agent should be one static binary or a container, and how it updates itself.

## Local development

Set `SERVER_AGENT_MODE=mock`. The panel then uses `lib/server-agent/mock.ts`: an in-memory agent
with a few containers, two domains and a firewall, one set per server uuid, reset when the process
restarts. It follows this contract including the failure cases (port conflicts, duplicate domains,
locked rules), so the error handling gets exercised. Every page shows a banner saying the data is
sample data. **Never set it in production.**

To try the real client against a fake agent, serve the endpoints above, verify requests with
`verifyAgentRequest()`, and point an `AgentTarget` at it. `agent-transport.test.ts` does exactly
this on a loopback port.

## Versioning

Paths carry the major version. Within `v1` the platform ignores fields it does not know, so the agent
may add fields freely; it must not rename, remove or retype one. A breaking change is `/v2`, served
next to `/v1` until no enrolled server needs `/v1`. `GET /v1/health` reports the agent's own version.
