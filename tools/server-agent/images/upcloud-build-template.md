# Building the prepared panel template on UpCloud

**Not run yet.** Staging has no real UpCloud token on purpose; this is the procedure for the production
rollout. The reverb equivalent is `tools/reverb-upcloud/images/build-panel-image.sh`, which is run.

The template is Ubuntu 24.04 with Docker and the panel agent installed but not enabled, so a new server
only writes the agent's `config.json` and starts it (`SERVER_AGENT_PREPARED_TEMPLATES`,
`agent-cloud-init.ts` `prepared: true`).

## Before you start

- Check in UpCloud's API docs whether a private template can be used in every zone or must be copied
  to each zone we sell (`POST /1.3/storage/{uuid}/clone` with `zone`). Record the answer here.
- The build server costs a few cents an hour; delete it at the end.

## Steps

1. Create a server from the public Ubuntu 24.04 template in the zone (smallest plan, 10 GB disk), with
   an SSH key and **no** `user_data`.
2. Over SSH as root, run the same steps as the reverb script's `lxc exec` block: install `docker.io`
   and `curl`, create the `mcloud-agent` system user and group (`AGENT_USER_SETUP`), copy
   `tools/server-agent/mcloud-agent.service`, `mcloud-docker-filter.socket` and
   `mcloud-docker-filter.service` to `/etc/systemd/system/` and `tools/server-agent/agent-preflight.sh`
   to `/usr/local/lib/mcloud/` (mode 0755), download the pinned binary from `AGENT_RELEASE.url`, check
   `AGENT_RELEASE.sha256`, install it at `/var/lib/mcloud/bin/mcloud-agent` (0755, owned by
   `mcloud-agent`, folder 0700) and at `/usr/local/lib/mcloud/mcloud-docker-filter` (0755, owned by
   root), `systemctl daemon-reload`, `systemctl enable docker mcloud-docker-filter.socket`.
   Do **not** enable `mcloud-agent`. Then `apt-get clean`, remove `/var/lib/apt/lists/*` and
   `/var/lib/mcloud/agent` (keep `/var/lib/mcloud/bin`), `cloud-init clean --logs --machine-id`, empty
   `/etc/machine-id`, remove root's `~/.ssh/authorized_keys` and shell history.
3. Stop the server: `POST /1.3/server/{uuid}/stop` (soft), wait for `stopped`.
4. Turn its disk into a template: `POST /1.3/storage/{storage uuid}/templatize` with
   `{"storage": {"title": "Ubuntu Server 24.04 LTS with Menengai panel"}}`. Wait until the template's
   state is `online`.
5. If templates are per zone, clone it to each zone we sell.
6. Delete the build server with its disk: `DELETE /1.3/server/{uuid}?storages=1`.
7. Add the template uuid(s) to `SERVER_AGENT_PREPARED_TEMPLATES` in production and redeploy.
8. Create a server from it and time create → enrolled (target under 90 seconds); record it in a
   `docs/test-runs/` entry.

Rebuild when Ubuntu or Docker needs it, not for agent releases: agents update themselves to the pinned
release on their first heartbeat.
