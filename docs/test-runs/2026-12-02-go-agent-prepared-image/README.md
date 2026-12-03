# 2026-12-02: Go agent, prepared image, heartbeat and delete on reverb

**What was tested.** The Go agent (`server-agent-v0.3.0`, pinned) on a real reverb VM made from the
prepared image, against staging (auto-deployed from `staging` at c5e6eeb). The server row and token
were written the way the new create flow writes them (intent row first, then the VM with its
`mcloud-server-id` label, then the uuid attached), in the spiritb test org with `backend = 'reverb'`,
and the VM was created through the stand-in's API. The delete ran `deleteServerFlow` itself against
the stand-in and the database. The panel UI was not driven in this run.

| Check | Result |
|---|---|
| Release workflow, tags `server-agent-v0.2.0` and `v0.3.0` | pass; binary 8,134,816 and 8,183,968 bytes |
| CI: platform client against the Go agent over pinned TLS (`agent-contract.test.ts`) | pass, 7/7 |
| Local run of the release binary, idle | 4 MB RSS |
| Build the prepared image on reverb (`build-panel-image.sh`) | pass, 3 min 15 s; binary hash checked; 675 MiB image |
| Stand-in keeps and lists the `mcloud-server-id` label | pass |
| **Create → enrolled, prepared image** | **41 s** (target < 90 s; slice 1 took about 6 minutes) |
| Agent memory on the VM after enrolment | 13.5 MB RSS (target < 20 MB) |
| First heartbeat recorded (`agent_last_seen_at`, `agent_version` 0.3.0) | 1 s after enrolment |
| Staging routes: heartbeat and reconcile refuse unsigned/unauthorised calls; install script served | 401, 401, 200 |
| Delete a **running** server: deleting → hard stop → delete → row removed | pass, 5 s; VM gone in LXD; row and enrolment gone |

**Found along the way.**
- `lxc launch` reads a config from stdin, so the first image-build attempt (remote script on stdin)
  failed at once. The script now copies the remote part as a file and runs it with stdin closed.
- The stand-in listens on reverb's Tailscale address only (`100.93.136.94:8731`), not 127.0.0.1.

**Not covered here, still to run through the staging panel:** the Delete button and Reinstall agent in
the UI, the reconciler (needs `SERVERS_CRON_SECRET` on staging and `SERVERS_CRON_SECRET_STAGING` in
GitHub), an update from 0.3.0 to a later release and a forced rollback.
