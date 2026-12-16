#!/usr/bin/env bash
# Builds the prepared Ubuntu 24.04 image on reverb: Docker installed and enabled, the mcloud-agent
# user, the pinned panel agent (its own copy in /var/lib/mcloud/bin, a root-owned copy for the Docker
# filter), the units and the rollback script installed, the filter socket enabled and the agent not
# enabled, cloud-init reset so the image boots like new. Published to reverb's LXD image store as
# mcloud-ubuntu-24.04-panel, which the stand-in's "Ubuntu Server 24.04 LTS with Menengai panel" template launches.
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

AGENT_DIR="$ROOT/tools/server-agent"
scp -q "$AGENT_DIR/mcloud-agent.service" "$AGENT_DIR/mcloud-docker-filter.socket" \
  "$AGENT_DIR/mcloud-docker-filter.service" "$AGENT_DIR/agent-preflight.sh" "$HOST:/tmp/"
# The remote part is copied as a file, not fed on stdin: lxc reads stdin (lxc launch takes YAML there).
ssh "$HOST" 'cat > /tmp/mcloud-build-panel-image.sh' <<'REMOTE'
set -euo pipefail
VM=mcloud-panel-image-build
ALIAS=mcloud-ubuntu-24.04-panel
lxc delete --force "$VM" 2>/dev/null || true
lxc launch ubuntu:24.04 "$VM" --vm -c limits.cpu=2 -c limits.memory=2GiB
for i in $(seq 1 60); do lxc exec "$VM" -- true 2>/dev/null && break; sleep 3; done
lxc exec "$VM" -- cloud-init status --wait >/dev/null || true
for unit in mcloud-agent.service mcloud-docker-filter.socket mcloud-docker-filter.service; do
  lxc file push "/tmp/$unit" "$VM/etc/systemd/system/$unit"
done
lxc exec "$VM" -- mkdir -p /usr/local/lib/mcloud
lxc file push /tmp/agent-preflight.sh "$VM/usr/local/lib/mcloud/agent-preflight.sh"
lxc exec "$VM" --env URL="$URL" --env SHA="$SHA" -- sh -euc '
  export DEBIAN_FRONTEND=noninteractive
  apt-get update
  apt-get install -y docker.io curl
  # Same as AGENT_USER_SETUP in agent-cloud-init.ts.
  getent group mcloud-agent >/dev/null || groupadd --system mcloud-agent
  id -u mcloud-agent >/dev/null 2>&1 || useradd --system --gid mcloud-agent --home-dir /var/lib/mcloud \
    --no-create-home --shell /usr/sbin/nologin mcloud-agent
  chmod 0755 /usr/local/lib/mcloud/agent-preflight.sh
  chmod 0644 /etc/systemd/system/mcloud-agent.service /etc/systemd/system/mcloud-docker-filter.socket \
    /etc/systemd/system/mcloud-docker-filter.service
  curl -fsSL "$URL" -o /tmp/mcloud-agent
  echo "$SHA  /tmp/mcloud-agent" | sha256sum -c -
  mkdir -p /var/lib/mcloud/bin
  chmod 0700 /var/lib/mcloud/bin
  install -o mcloud-agent -g mcloud-agent -m 0755 /tmp/mcloud-agent /var/lib/mcloud/bin/mcloud-agent
  chown mcloud-agent:mcloud-agent /var/lib/mcloud/bin
  install -o root -g root -m 0755 /tmp/mcloud-agent /usr/local/lib/mcloud/mcloud-docker-filter
  rm -f /tmp/mcloud-agent
  systemctl daemon-reload
  systemctl enable docker mcloud-docker-filter.socket
  apt-get clean
  rm -rf /var/lib/apt/lists/* /var/lib/mcloud/agent
  cloud-init clean --logs --machine-id
  truncate -s 0 /etc/machine-id
'
lxc stop "$VM"
lxc image delete "$ALIAS" 2>/dev/null || true
lxc publish "$VM" --alias "$ALIAS" description="Ubuntu 24.04 with Docker and the Menengai panel agent"
lxc delete "$VM"
rm -f /tmp/mcloud-agent.service /tmp/mcloud-docker-filter.socket /tmp/mcloud-docker-filter.service /tmp/agent-preflight.sh
lxc image info "$ALIAS" | sed -n '1,6p'
REMOTE
ssh "$HOST" "URL='$URL' SHA='$SHA' bash /tmp/mcloud-build-panel-image.sh < /dev/null; rc=\$?; rm -f /tmp/mcloud-build-panel-image.sh; exit \$rc"
