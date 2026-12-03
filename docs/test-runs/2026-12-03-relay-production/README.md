# 2026-12-03: Agent relay in production, reverb enrolled as an own server

**What was tested.** The production rollout of the agent relay
(`docs/superpowers/specs/2026-12-03-agent-relay-design.md`), followed in the order of "Relay rollout
order" in [server-agent.md](../../server-agent.md#release-process), ending with reverb enrolled as an own
server against production (`mcloud.co.ke`) with agent `server-agent-v0.5.0`.

| Check | Result |
|---|---|
| Production relay Worker deployed (`relay.mcloud.co.ke`), `RELAY_SECRET` set | done |
| Vercel production env: `SERVER_AGENT_SIGNING_KEY`, `SERVER_AGENT_RELAY_URL`, `SERVER_AGENT_RELAY_SECRET`, `SERVER_AGENT_INSTALL`, `SERVER_AGENT_PLATFORM_URL` | all set |
| Cloudflare rate-limiting rule on `/v1/connect` | set in the dashboard |
| Staging merged into main (PR #17), `server-agent-v0.5.0` cut and pinned on main (PR #18) | done |
| Reverb enrolled as an own server with production | pass: `kind = 'own'`, `lifecycle = 'active'`, enrolled 17:27 UTC, agent 0.5.0 |
| Heartbeats through the relay | pass: `agent_last_seen_at` kept current (last checked 18:10 UTC) |
| Protected containers: try to stop Dokploy from the production panel | pass on the panel side: every container on reverb is Swarm-managed (Dokploy, its Postgres, staging), so Apps shows only Logs and the lock icon on each row, with no Stop, Restart or Remove |

**Not exercised.** The agent's own refusal of `stop`/`restart`/`DELETE` on a protected container: the
panel offers no button to send one, and sending a signed request by hand on the machine that runs
staging was not worth the risk. The refusal is covered by the agent's unit tests.

**Found along the way.**
- The staging branch still pinned `0.5.0-rc.1` after main pinned `0.5.0`, so the staging site kept
  offering the release candidate. The staging VM on 0.4.0 can't compare pre-release versions, so it
  ignored the offer and its Update button answered "not newer". Fixed by fast-forwarding `staging` to
  main (`5904e5c`). After a release is pinned on main, bring staging up to main as well.
- `SERVER_AGENT_INSTALL` is set for Vercel preview deployments, but the relay variables are set for
  production only. A preview deployment would install agents that have no relay to connect to.
