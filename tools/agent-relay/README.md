# agent-relay

The Cloudflare Worker that lets the platform reach server agents behind NAT. Each agent dials out over
a WebSocket; one SQLite-backed Durable Object per server (`ServerRelay`, named by the server id) holds
that socket. The platform posts a signed v1 request envelope, the object sends it down the socket and
answers with the agent's signed reply. The relay only checks who connects; it never reads or changes
the v1 payload, and the platform verifies every reply's signature itself.
Design: `docs/superpowers/specs/2026-12-03-agent-relay-design.md`. Wire types:
`@mcloud/agent-protocol/relay-wire`.

Runs on the Workers Free plan (SQLite-backed Durable Objects, WebSocket Hibernation API; keep-alive
pings are answered by an auto-response, so an idle agent does not wake its object).

## Endpoints

**`GET /v1/connect`** (WebSocket upgrade, from the agent) with `x-mcloud-server` (server uuid),
`x-mcloud-agent-timestamp` (unix seconds, within 60 s) and `x-mcloud-agent-signature` (base64url
ASN.1 ECDSA-SHA256 by the agent's TLS key over `mcloud-agent-connect-v1\n<server id>\n<timestamp>`).

| Answer | When |
| --- | --- |
| `101` | Signature checks against the certificate pinned at enrolment. A newer connect closes the older socket (code 4000) and fails its in-flight requests. |
| `401 {code:'unauthorized'}` | Bad timestamp or signature, server not enrolled, or the platform's certificate route failing. The agent retries. |
| `410 {code:'removed'}` | The platform says the server no longer exists. The agent stops for good. |
| `400` / `426` | Not a uuid / not a WebSocket upgrade. |

The Worker refuses a connect before touching any Durable Object when the timestamp is missing or
outside the 60 s window or the signature is not well-formed base64url DER ECDSA (`gateRequest` in
`src/relay-logic.ts`), so junk connects cost no Durable Object request. It lowercases the server id
once; that value names the object and is the id the signature is checked over and the platform is asked
about.

The certificate comes from `GET <PLATFORM_ORIGIN>/api/agent/relay/cert?server=<id>` (with
`x-relay-secret`) and is cached in the object's storage with the time it was fetched. For 5 minutes a
connect that verifies against the cache is accepted without asking the platform. After that the
platform is asked again: a certificate replaces the cache (so an old key stops working), `404 removed`
drops it and the agent gets `410`, and any other answer (409, 401, 5xx, network) falls back to the
stale cached certificate, so a platform outage never strands an agent. When a connect fails against
the cache (Reinstall agent pins a new certificate) the relay fetches it again too. Fetches happen at
most once every 5 s per server. Each accepted connect signature is remembered for 120 s and refused
if it is sent again (replay).

**`POST /v1/servers/<id>/request`** (from the platform) with `x-relay-secret` and a `RelayRequest`
body (at most 1.5 MB; `timeoutMs` is capped at 180 s).

| Answer | When |
| --- | --- |
| `200` + `RelayReply` | The agent answered (whatever its v1 status). |
| `401 {code:'unauthorized'}` | Bad secret. |
| `400 {code:'invalid'}` | Not a uuid, or not a valid envelope. |
| `413 {code:'too_large'}` | Envelope over 1.5 MB. |
| `503 {code:'no_agent'}` | No agent connected (answered at once), or its socket closed or was replaced mid-request. |
| `504 {code:'timeout'}` | No reply within `timeoutMs`. |
| `502 {code:'reply_too_large'}` / `{code:'bad_reply'}` | Reply body over 5 MB, or a malformed chunked reply. |
| `409 {code:'duplicate_id'}` | A request with that id is already in flight. |

**`POST /v1/servers/<id>/disconnect`** (from the platform, when it removes a server) with
`x-relay-secret`: the object closes the agent's socket (code 4410, reason `removed`), fails its
in-flight requests (`503 no_agent`) and forgets the cached certificate, then answers `204`. The agent
reconnects, the platform's cert route answers `404 removed` and the agent gets `410` and stops. Bad
secret `401`; not a uuid `400`.

### Frames on the socket

`{type:'request',request}` down; `{type:'reply',reply}`, `{type:'chunk',id,seq,last,data}` and
`{type:'ping'}` up; `{type:'pong'}` down. A reply whose frame would be over 512 KB is sent as chunks:
concatenating the base64-decoded `data` of chunks `seq` 0, 1, 2, … (the one with `last: true` ends it)
gives the UTF-8 JSON of the `RelayReply` object. Each chunk's `data` decodes to at most 512 KB; a
single message from the agent may be at most 1 MiB. A request frame can be up to ~1.5 MB.

## Configuration

| Name | Kind | Meaning |
| --- | --- | --- |
| `PLATFORM_ORIGIN` | var (`wrangler.jsonc`) | `https://staging.mcloud.co.ke` (staging), `https://mcloud.co.ke` (production) |
| `RELAY_SECRET` | secret | Shared with the platform's `SERVER_AGENT_RELAY_SECRET` |
| `SERVERS` | Durable Object binding | `ServerRelay` |

Environments: `staging` → `relay-staging.mcloud.co.ke`, `production` → `relay.mcloud.co.ke` (Worker
custom domains). The top level of `wrangler.jsonc` is for local dev only; never deploy without `--env`.

## Tests

```sh
npm test -w @mcloud/agent-relay        # node:test over src/relay-logic.ts
npm run typecheck -w @mcloud/agent-relay
```

The Worker and the Durable Object stay thin; their decisions live in `src/relay-logic.ts`.

## Local dev

```sh
cd tools/agent-relay
printf 'RELAY_SECRET=%s\n' "$(openssl rand -hex 16)" > .dev.vars   # gitignored
npx wrangler dev --ip 127.0.0.1 --port 8787                         # PLATFORM_ORIGIN=http://localhost:3000
curl -i http://127.0.0.1:8787/v1/servers/00aa11bb-2222-4333-8444-555566667777/request \
  -H "x-relay-secret: $(cut -d= -f2 .dev.vars)" -d '{}'              # 503 no_agent
```

Override the platform with `--var PLATFORM_ORIGIN:http://127.0.0.1:<port>`.

## Deploy (by hand, with the owner)

```sh
cd tools/agent-relay
npx wrangler secret put RELAY_SECRET --env staging       # prompts for the value
npm run deploy:staging
npx wrangler secret put RELAY_SECRET --env production
npm run deploy:production
```

Then set `SERVER_AGENT_RELAY_URL` and `SERVER_AGENT_RELAY_SECRET` on the matching platform deployment.

Production order (full runbook: "Relay rollout order" in `docs/server-agent.md`):

1. Deploy the production relay, set its `RELAY_SECRET`, and set `SERVER_AGENT_RELAY_URL` /
   `SERVER_AGENT_RELAY_SECRET` on Vercel production **before** merging staging into main:
   `AGENT_RELEASE` and the relay transport travel with the code.
2. Add a Cloudflare rate-limiting rule on `/v1/connect` for each relay hostname (the Free plan includes
   one rule; match both hosts) before enrolling anything in production.
3. Before merging, check production for enrolled agents
   (`select count(*) from servers where backend='upcloud' and agent_cert_pem is not null`): each loses
   its panel until its agent self-updates to the relay release.
