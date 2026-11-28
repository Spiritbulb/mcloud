# 2026-11-28: server agent slice 1, end to end on staging

**What was tested.** A real VM on reverb (through the stand-in) created from the staging panel in
the `spiritb` org, the agent installed by cloud-init, enrolment, and the panel driving the agent.
Staging ran `staging` at 206a769 with `SERVER_AGENT_INSTALL=1`,
`SERVER_AGENT_PLATFORM_URL=https://staging.mcloud.co.ke` and a staging signing key;
`AGENT_RELEASE` pinned to `server-agent-v0.1.0`
(`cf3dead3e0fd03091a79471a7c64ec62e4bdfadaaa7623e3b775c603fd3fa6bf`). Driven with Playwright
on a signed-in session. Screenshots are not committed: they show a real person's name and email.

| Check | Result |
|---|---|
| Release workflow on tag `server-agent-v0.1.0` | pass; binary hash matches its `.sha256` |
| Migration `20261128_server_agent_enrolment.sql` via `db:migrate` | applied; regenerated types identical to the hand-written ones |
| Single use (M7), in a rolled-back block | first call returns the server's uuid; second call and an expired token return null; execute only for `service_role` |
| Create `agent-e2e` (Ubuntu 24.04, 1 GB) | 201; response has no `user_data` or token; enrolment row with a 24 h expiry and a 64-char hash |
| Panel while cloud-init runs | "Installing the panel agent…" |
| Agent enrols | enrolled 5 s after the unit started; version 0.1.0, certificate stored, token marked used; `config.json` no longer holds the token |
| Overview | **fail, then pass**: "Couldn't reach the server's agent" because the stand-in reported `docker0` (172.17.0.1) as the server address once Docker was installed. Fixed in the stand-in (52807da); then live CPU, memory, disk and traffic |
| Tabs | Overview and Apps only; `/network` renders the 404 page |
| Run `nginx:alpine`, 80 on server port 8080 | running, `8080→80`; `curl http://10.77.0.191:8080/` from reverb gives 200 |
| Logs | nginx entrypoint output shown |
| Server port 22 | refused in the form: "Port 22 is used by the server itself. Pick another one." (the agent's own `invalid` check is covered by its unit tests, not exercised here) |
| `systemctl restart mcloud-agent` | active; no re-enrolment; certificate and state unchanged; the panel kept working |
| VM stop and start (accidental: the script hit the server's Stop) | agent came back on boot and nginx restarted with it |
| Stop, then remove nginx from its row | stopped (`Exited (0)`), then removed; the VM agrees |
| Delete the VM | needs it stopped first (409 otherwise, shown as a Cloudflare 502); then `{"ok":true}`; server row and enrolment row gone |

**Found along the way.**
- The reverb stand-in reported guest bridges (`docker0`, `br-*`, `veth*`) as the server address.
  Fixed (52807da, with a test). Real UpCloud reports only the NICs it attached.
- Staging route-handler redirects went to `https://0.0.0.0:3000/...` (`/org`, `/auth/handoff`,
  `/auth/post-login`, `/org/pick`, `/settings`), because behind Dokploy `request.url` carries the
  container's bind address. Fixed with relative redirects (77b2b57).
- spiritb.uk's staging handoff failed with 405: `MCLOUD_STAGING_BASE` on Vercel lacked
  `/api/partner`.
- There is no delete button in the panel, and deleting a running server fails with an opaque 502.
