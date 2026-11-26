#!/usr/bin/env bash
# Deploy the reverb UpCloud stand-in to reverb as a systemd user unit.
# Usage: tools/reverb-upcloud/deploy.sh [ssh-host]   (default bentley@reverb)
set -euo pipefail

HOST="${1:-bentley@reverb}"
DIR="$(cd "$(dirname "$0")" && pwd)"

# Reverb's distro Node is built without TypeScript support, so ship plain JS.
rm -rf "$DIR/dist"
(cd "$DIR" && npx tsc -p tsconfig.build.json)

ssh "$HOST" 'mkdir -p ~/reverb-upcloud ~/.config/systemd/user && rm -rf ~/reverb-upcloud/src'
rsync -a --delete "$DIR/dist/" "$HOST:reverb-upcloud/dist/"
rsync -a "$DIR/package.json" "$HOST:reverb-upcloud/package.json"
rsync -a "$DIR/reverb-upcloud.service" "$HOST:.config/systemd/user/reverb-upcloud.service"

ssh "$HOST" bash -s <<'REMOTE'
set -euo pipefail
ENV_DIR="$HOME/.config/reverb-upcloud"
ENV_FILE="$ENV_DIR/env"
mkdir -p "$ENV_DIR"
chmod 700 "$ENV_DIR"
if [ ! -f "$ENV_FILE" ]; then
  umask 077
  TOKEN="$(openssl rand -hex 32)"
  printf 'REVERB_UPCLOUD_TOKEN=%s\n' "$TOKEN" > "$ENV_FILE"
  echo "New token (shown once; put it in UPCLOUD_API_TOKEN): $TOKEN"
fi

if [ "$(loginctl show-user "$USER" -p Linger --value 2>/dev/null)" != "yes" ]; then
  loginctl enable-linger "$USER" 2>/dev/null \
    || echo "Could not enable lingering. Run once on reverb: sudo loginctl enable-linger $USER"
fi

systemctl --user daemon-reload
systemctl --user enable --now reverb-upcloud
systemctl --user restart reverb-upcloud
sleep 1
systemctl --user is-active reverb-upcloud
REMOTE
