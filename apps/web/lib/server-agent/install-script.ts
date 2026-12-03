// apps/web/lib/server-agent/install-script.ts
// The script behind "Reinstall agent" (GET /api/agent/install): installs or reinstalls the panel agent
// on a Debian or Ubuntu server, wiping its old state so it enrols again with a fresh token. It holds
// no secret: the person passes the token in MCLOUD_ENROL_TOKEN. Pure.
import { AGENT_PREFLIGHT_PATH, AGENT_PREFLIGHT_SCRIPT, AGENT_SERVICE_UNIT, assertSafeRelease, type AGENT_RELEASE } from './agent-cloud-init'

type Release = typeof AGENT_RELEASE

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/

/** An https origin with nothing the shell would act on inside single quotes. */
function safeOrigin(platformUrl: string): string {
  let u: URL
  try {
    u = new URL(platformUrl)
  } catch {
    throw new Error('platform URL is not a URL')
  }
  if (u.protocol !== 'https:' || u.origin !== platformUrl.replace(/\/+$/, '') || !/^[A-Za-z0-9.:/-]+$/.test(u.origin)) {
    throw new Error('platform URL must be a plain https origin')
  }
  return u.origin
}

export function installScript(opts: { platformUrl: string; release: Release }): string {
  const { release } = opts
  assertSafeRelease(release)
  const origin = safeOrigin(opts.platformUrl)
  return `#!/bin/sh
# Menengai Cloud panel agent: install or reinstall. Run as root with MCLOUD_ENROL_TOKEN set to the
# token the panel showed (single use, valid 24 hours). Wipes the agent's old state, so the server
# enrols again and the platform pins its new certificate. The new binary is downloaded and checked
# before the running agent is touched, and nothing runs until the whole script has arrived.
set -eu
main() {
  token="\${MCLOUD_ENROL_TOKEN:-}"
  case "$token" in
    ""|*[!A-Za-z0-9_-]*) echo "Set MCLOUD_ENROL_TOKEN to the token from the panel." >&2; exit 1 ;;
  esac
  if [ "\${#token}" -ne 43 ]; then echo "That enrolment token is not valid." >&2; exit 1; fi
  if [ "$(id -u)" -ne 0 ]; then echo "Run this as root." >&2; exit 1; fi
  # packages:begin
  # docker.io only when Docker is missing: a server with Docker from docker-ce must not get a second one.
  if ! command -v docker >/dev/null 2>&1; then
    apt-get update
    DEBIAN_FRONTEND=noninteractive apt-get install -y docker.io curl
  elif ! command -v curl >/dev/null 2>&1; then
    apt-get update
    DEBIAN_FRONTEND=noninteractive apt-get install -y curl
  fi
  # packages:end
  tmp="$(mktemp)"
  curl -fsSL '${release.url}' -o "$tmp"
  echo "${release.sha256}  $tmp" | sha256sum -c -

  # Keep config.json's "protected" list (containers the panel may not stop or remove) across the
  # wipe. No jq on a fresh server, so: drop all whitespace so a hand-edited multi-line array is one
  # line, cut out the array (container names never contain a bracket), and keep it only if it is
  # a list of plain quoted names. Anything else is dropped rather than copied into the new file.
  # protected:begin
  keep=""
  if [ -r /var/lib/mcloud/agent/config.json ]; then
    list="$(tr -d '[:space:]' < /var/lib/mcloud/agent/config.json | sed -n 's/.*"protected":\\(\\[[^]]*\\]\\).*/\\1/p')"
    if printf '%s' "$list" | grep -Eq '^\\[("[A-Za-z0-9_.-]+"(,"[A-Za-z0-9_.-]+")*)?\\]$'; then keep=",\\"protected\\":$list"; fi
  fi
  # protected:end
  systemctl stop mcloud-agent 2>/dev/null || true
  mkdir -p /var/lib/mcloud/agent
  chmod 700 /var/lib/mcloud/agent
  rm -rf /var/lib/mcloud/agent/*
  umask 077
  printf '{"platformUrl":"%s","enrolToken":"%s"%s}' '${origin}' "$token" "$keep" > /var/lib/mcloud/agent/config.json
  umask 022
  mkdir -p /usr/local/lib/mcloud
  cat > ${AGENT_PREFLIGHT_PATH} <<'PREFLIGHT'
${AGENT_PREFLIGHT_SCRIPT}PREFLIGHT
  chmod 0755 ${AGENT_PREFLIGHT_PATH}
  cat > /etc/systemd/system/mcloud-agent.service <<'UNIT'
${AGENT_SERVICE_UNIT}UNIT
  install -m 0755 "$tmp" /usr/local/bin/mcloud-agent
  rm -f "$tmp" /usr/local/bin/mcloud-agent.previous
  systemctl daemon-reload
  systemctl enable docker mcloud-agent
  systemctl start docker
  systemctl restart mcloud-agent
  echo "The panel agent is installed. It connects to the panel within a minute."
}
main "$@"
`
}

/** The one line the panel shows. The server's login user is root, so no sudo. */
export function reinstallCommand(platformUrl: string, token: string): string {
  if (!TOKEN_RE.test(token)) throw new Error('not an enrolment token')
  return `curl -fsSL ${safeOrigin(platformUrl)}/api/agent/install | MCLOUD_ENROL_TOKEN=${token} sh`
}
