// apps/web/lib/server-agent/install-script.ts
// The script behind "Reinstall agent" (GET /api/agent/install): installs or reinstalls the panel agent
// on a Debian or Ubuntu server, wiping its old state so it enrols again with a fresh token. It holds
// no secret: the person passes the token in MCLOUD_ENROL_TOKEN. Pure.
import {
  AGENT_BIN_PATH,
  AGENT_DOCKER_FILTER_PATH,
  AGENT_DOCKER_FILTER_SERVICE_UNIT,
  AGENT_DOCKER_FILTER_SOCKET_UNIT,
  AGENT_PREFLIGHT_PATH,
  AGENT_PREFLIGHT_SCRIPT,
  AGENT_SERVICE_UNIT,
  AGENT_USER,
  AGENT_USER_SETUP,
  assertSafeRelease,
  type AGENT_RELEASE,
} from './agent-cloud-init'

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
# Menengai Cloud panel agent: install or reinstall. Run with sudo (or as root), with
# MCLOUD_ENROL_TOKEN set to the token the panel showed (single use, valid 24 hours):
#   curl -fsSL ${origin}/api/agent/install | sudo MCLOUD_ENROL_TOKEN=<token> sh
#
# What it does as root, once: installs Docker and curl if they are missing, creates the system user
# ${AGENT_USER}, puts the agent in ${AGENT_BIN_PATH} (owned by that user, so it can update
# itself), puts a root-owned copy at ${AGENT_DOCKER_FILTER_PATH} that filters what the agent may ask
# Docker, and writes their systemd units. After that the agent runs as ${AGENT_USER}, not root,
# and reaches Docker only through the filter, which refuses privileged containers and host mounts.
#
# Wipes the agent's old state, so the server enrols again and the platform pins its new
# certificate. The new binary is downloaded and checked before the running agent is touched, and
# nothing runs until the whole script has arrived.
set -eu
main() {
  token="\${MCLOUD_ENROL_TOKEN:-}"
  case "$token" in
    ""|*[!A-Za-z0-9_-]*) echo "Set MCLOUD_ENROL_TOKEN to the token from the panel." >&2; exit 1 ;;
  esac
  if [ "\${#token}" -ne 43 ]; then echo "That enrolment token is not valid." >&2; exit 1; fi
  if [ "$(id -u)" -ne 0 ]; then
    echo "This installs a system service, so it needs root once. Put sudo after the pipe:" >&2
    echo "  curl -fsSL ${origin}/api/agent/install | sudo MCLOUD_ENROL_TOKEN=<token> sh" >&2
    exit 1
  fi
  # checks:begin
  # Fail before changing anything on a server this script can't finish on (other systems: SPI-92).
  if [ ! -d /run/systemd/system ] || ! command -v systemctl >/dev/null 2>&1; then
    echo "This server doesn't run systemd, which the panel agent needs. Debian and Ubuntu use it." >&2; exit 1
  fi
  if ! command -v useradd >/dev/null 2>&1; then
    echo "This server has no useradd, which the panel agent needs to create its own user." >&2; exit 1
  fi
  if ! command -v apt-get >/dev/null 2>&1 && ! { command -v docker >/dev/null 2>&1 && command -v curl >/dev/null 2>&1; }; then
    echo "This server has no apt-get to install Docker and curl. Install them first, or use Debian or Ubuntu." >&2; exit 1
  fi
  # checks:end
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
  systemctl stop mcloud-agent mcloud-docker-filter.service mcloud-docker-filter.socket 2>/dev/null || true
  # user:begin
  ${AGENT_USER_SETUP}
  # Never in the docker group: that is root by another name. Docker goes through the filter.
  if id -nG ${AGENT_USER} | tr ' ' '\\n' | grep -qx docker; then gpasswd -d ${AGENT_USER} docker >/dev/null; fi
  # user:end
  mkdir -p /var/lib/mcloud/agent /var/lib/mcloud/bin
  chmod 700 /var/lib/mcloud/agent /var/lib/mcloud/bin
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
  cat > /etc/systemd/system/mcloud-docker-filter.socket <<'UNIT'
${AGENT_DOCKER_FILTER_SOCKET_UNIT}UNIT
  cat > /etc/systemd/system/mcloud-docker-filter.service <<'UNIT'
${AGENT_DOCKER_FILTER_SERVICE_UNIT}UNIT
  install -o ${AGENT_USER} -g ${AGENT_USER} -m 0755 "$tmp" ${AGENT_BIN_PATH}
  install -o root -g root -m 0755 "$tmp" ${AGENT_DOCKER_FILTER_PATH}
  chown -R ${AGENT_USER}:${AGENT_USER} /var/lib/mcloud/agent /var/lib/mcloud/bin
  # The agent used to run as root from /usr/local/bin. Remove that copy.
  rm -f "$tmp" ${AGENT_BIN_PATH}.previous ${AGENT_BIN_PATH}.new /usr/local/bin/mcloud-agent /usr/local/bin/mcloud-agent.previous /usr/local/bin/mcloud-agent.new
  systemctl daemon-reload
  systemctl enable docker mcloud-docker-filter.socket mcloud-agent
  systemctl start docker mcloud-docker-filter.socket
  systemctl restart mcloud-agent
  echo "The panel agent is installed and runs as the ${AGENT_USER} user, not root."
  echo "It reaches Docker through a filter that refuses privileged containers and host mounts."
  echo "It connects to the panel within a minute."
}
main "$@"
`
}

/**
 * The one line the panel shows. sudo goes after the pipe, so the script (not curl) runs as root and
 * the token reaches it. Our own servers log in as root, which may have no sudo, so they get the plain
 * form; on someone's own machine they usually log in as a normal user.
 */
export function reinstallCommand(platformUrl: string, token: string, opts: { sudo: boolean } = { sudo: true }): string {
  if (!TOKEN_RE.test(token)) throw new Error('not an enrolment token')
  const run = opts.sudo ? `sudo MCLOUD_ENROL_TOKEN=${token} sh` : `MCLOUD_ENROL_TOKEN=${token} sh`
  return `curl -fsSL ${safeOrigin(platformUrl)}/api/agent/install | ${run}`
}
