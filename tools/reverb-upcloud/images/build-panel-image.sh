#!/usr/bin/env bash
# Builds the prepared Ubuntu 24.04 image on reverb: Docker installed and enabled, the pinned panel
# agent, its unit and its rollback script installed but not enabled, cloud-init reset so the image
# boots like new. Published to reverb's LXD image store as mcloud-ubuntu-24.04-panel, which the
# stand-in's "Ubuntu Server 24.04 LTS with Menengai panel" template launches.
#
# Usage (from the repo, on a machine that can ssh to reverb):
#   tools/reverb-upcloud/images/build-panel-image.sh [ssh-host]     (default bentley@reverb)
# Re-running replaces the image. The agent version comes from AGENT_RELEASE in
# apps/web/lib/server-agent/agent-cloud-init.ts; agents update themselves after that.
set -euo pipefail

HOST="${1:-bentley@reverb}"
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
CLOUD_INIT="$ROOT/apps/web/lib/server-agent/agent-cloud-init.ts"
URL="$(sed -n "s/^  url: '\(https:[^']*\)',$/\1/p" "$CLOUD_INIT")"
SHA="$(sed -n "s/^  sha256: '\([0-9a-f]\{64\}\)',$/\1/p" "$CLOUD_INIT")"
[ -n "$URL" ] && [ -n "$SHA" ] || { echo "could not read AGENT_RELEASE from $CLOUD_INIT" >&2; exit 1; }

scp -q "$ROOT/tools/server-agent/mcloud-agent.service" "$ROOT/tools/server-agent/agent-preflight.sh" "$HOST:/tmp/"
# The remote part is copied as a file, not fed on stdin: lxc reads stdin (lxc launch takes YAML there).
ssh "$HOST" 'cat > /tmp/mcloud-build-panel-image.sh' <<'REMOTE'
set -euo pipefail
VM=mcloud-panel-image-build
ALIAS=mcloud-ubuntu-24.04-panel
lxc delete --force "$VM" 2>/dev/null || true
lxc launch ubuntu:24.04 "$VM" --vm -c limits.cpu=2 -c limits.memory=2GiB
for i in $(seq 1 60); do lxc exec "$VM" -- true 2>/dev/null && break; sleep 3; done
lxc exec "$VM" -- cloud-init status --wait >/dev/null || true
lxc file push /tmp/mcloud-agent.service "$VM/etc/systemd/system/mcloud-agent.service"
lxc exec "$VM" -- mkdir -p /usr/local/lib/mcloud
lxc file push /tmp/agent-preflight.sh "$VM/usr/local/lib/mcloud/agent-preflight.sh"
lxc exec "$VM" --env URL="$URL" --env SHA="$SHA" -- sh -euc '
  export DEBIAN_FRONTEND=noninteractive
  apt-get update
  apt-get install -y docker.io curl
  systemctl enable docker
  chmod 0755 /usr/local/lib/mcloud/agent-preflight.sh
  chmod 0644 /etc/systemd/system/mcloud-agent.service
  curl -fsSL "$URL" -o /tmp/mcloud-agent
  echo "$SHA  /tmp/mcloud-agent" | sha256sum -c -
  install -m 0755 /tmp/mcloud-agent /usr/local/bin/mcloud-agent
  rm -f /tmp/mcloud-agent
  systemctl daemon-reload
  apt-get clean
  rm -rf /var/lib/apt/lists/* /var/lib/mcloud
  cloud-init clean --logs --machine-id
  truncate -s 0 /etc/machine-id
'
lxc stop "$VM"
lxc image delete "$ALIAS" 2>/dev/null || true
lxc publish "$VM" --alias "$ALIAS" description="Ubuntu 24.04 with Docker and the Menengai panel agent"
lxc delete "$VM"
rm -f /tmp/mcloud-agent.service /tmp/agent-preflight.sh
lxc image info "$ALIAS" | sed -n '1,6p'
REMOTE
ssh "$HOST" "URL='$URL' SHA='$SHA' bash /tmp/mcloud-build-panel-image.sh < /dev/null; rc=\$?; rm -f /tmp/mcloud-build-panel-image.sh; exit \$rc"
