# reverb-upcloud

A stand-in for the slice of the UpCloud API that `apps/web` uses, backed by LXD virtual machines on
reverb. Local dev and staging point `UPCLOUD_API_BASE` at it so the dashboard's Servers pages create
real, disposable, unbilled VMs. Design: `docs/superpowers/specs/2026-11-23-reverb-upcloud-design.md`.

It only ever lists or touches LXD instances it created (config key `user.upcloud.uuid`); hand-made VMs
such as `agent-test` are invisible to it.

## Environment (`~/.config/reverb-upcloud/env` on reverb)

| Variable | Default | Meaning |
| --- | --- | --- |
| `REVERB_UPCLOUD_TOKEN` | required | Bearer token clients send (`UPCLOUD_API_TOKEN` in the app) |
| `REVERB_UPCLOUD_HOSTS` | `100.93.136.94` | Comma-separated addresses to listen on |
| `REVERB_UPCLOUD_PORT` | `8731` | Port |
| `REVERB_UPCLOUD_MAX_MEMORY_MIB` | `8192` | Total memory all managed VMs may use |
| `LXD_SOCKET` | `/var/snap/lxd/common/lxd/unix.socket` | LXD API socket |

## Deploy

```sh
tools/reverb-upcloud/deploy.sh            # from the repo root; default host bentley@reverb
```

Compiles `src/` to plain JS (reverb's distro Node has no TypeScript support), copies it to
`~/reverb-upcloud`, installs the systemd user unit and restarts it. On first run it creates the env
file with a random token and prints the token once.

## Use it from the app

In `apps/web/.env.local` (dev) or the staging environment:

```
UPCLOUD_API_BASE=http://reverb:8731/1.3
UPCLOUD_API_TOKEN=<the stand-in token>
```

Only `next dev` and staging accept it; only orgs in `REVERB_UPCLOUD_ORGS` (default `spiritb`) can
create servers, and nothing is billed. VMs get private `10.77.0.x` addresses: SSH from reverb, or
tunnel through it (`ssh -J bentley@reverb -i key.pem root@10.77.0.x`).

## Cloud-init

Each VM gets a `#cloud-config` (hostname, root login, the request's SSH keys). When the create
request carries `server.user_data` (a string, at most 64 KB, else `400`), the VM's
`cloud-init.user-data` becomes a MIME `multipart/mixed`: the stand-in's config first, the platform's
verbatim second, both with `Merge-Type: list(append)+dict(recurse_array)+str()` so `packages`,
`write_files` and `runcmd` from both survive. `user_data` can carry a one-time secret, so it is
never returned by any endpoint.

## Check and operate

```sh
scp tools/reverb-upcloud/smoke.sh bentley@reverb:reverb-upcloud/ && ssh bentley@reverb bash reverb-upcloud/smoke.sh
ssh bentley@reverb journalctl --user -u reverb-upcloud -f      # logs
```

`smoke.sh` creates a 1 GB Ubuntu server, SSHes in, stops, renames and deletes it, and ends with
`SMOKE OK`. A VM deleted with `lxc delete` leaves an orphan row in `servers`; remove it by hand.
