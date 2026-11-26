#!/usr/bin/env bash
# End-to-end check of the stand-in. Run ON reverb:  bash smoke.sh
# Creates a 1 GB Ubuntu server, SSHes in, stops, renames and deletes it.
set -euo pipefail

source "$HOME/.config/reverb-upcloud/env"
BASE="${BASE:-http://100.93.136.94:8731/1.3}"
AUTH="Authorization: Bearer $REVERB_UPCLOUD_TOKEN"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

api() { curl -sS -H "$AUTH" -H 'Content-Type: application/json' "$@"; }
field() { python3 -c "import json,sys; d=json.load(sys.stdin); print(eval(sys.argv[1]))" "$1"; }

wait_state() { # uuid state [need_ip]
  for _ in $(seq 1 100); do
    S="$(api "$BASE/server/$1")"
    STATE="$(echo "$S" | field "d['server']['state']")"
    IP="$(echo "$S" | field "(d['server']['ip_addresses']['ip_address'] or [{'address':''}])[0]['address']")"
    if [ "$STATE" = "$2" ] && { [ -z "${3:-}" ] || [ -n "$IP" ]; }; then echo "$IP"; return 0; fi
    [ "$STATE" = error ] && { echo "server went to error" >&2; return 1; }
    sleep 3
  done
  echo "timed out waiting for $2 (last: $STATE)" >&2; return 1
}

ssh-keygen -q -t ed25519 -N '' -f "$WORK/key"
PUB="$(cat "$WORK/key.pub")"
TPL="$(api "$BASE/storage/template" | field "[s['uuid'] for s in d['storages']['storage'] if '24.04' in s['title']][0]")"
HOSTNAME_="smoke$(date +%s)"

BODY=$(python3 -c "import json,sys; print(json.dumps({'server':{'zone':'nl-ams1','title':'smoke','hostname':sys.argv[1],'plan':'STARTER-1xCPU-1GB','storage_devices':{'storage_device':[{'action':'clone','storage':sys.argv[2],'title':'disk','size':10}]},'login_user':{'username':'root','ssh_keys':{'ssh_key':[sys.argv[3]]}}}}))" "$HOSTNAME_" "$TPL" "$PUB")
UUID="$(api -X POST "$BASE/server" -d "$BODY" | field "d['server']['uuid']")"
echo "created $UUID"

IP="$(wait_state "$UUID" started ip)"
echo "started at $IP"
for _ in $(seq 1 40); do
  OUT="$(ssh -i "$WORK/key" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o ConnectTimeout=5 -o BatchMode=yes "root@$IP" hostname 2>/dev/null)" && break
  sleep 5
done
[ "${OUT:-}" = "$HOSTNAME_" ] || { echo "ssh hostname mismatch: '${OUT:-}'" >&2; exit 1; }
echo "ssh ok: $OUT"

api -X POST "$BASE/server/$UUID/stop" -d '{"stop_server":{"stop_type":"soft","timeout":60}}' >/dev/null
wait_state "$UUID" stopped >/dev/null
echo "stopped"

[ "$(api -X PUT "$BASE/server/$UUID" -d '{"server":{"title":"smoke-renamed"}}' | field "d['server']['title']")" = smoke-renamed ]
echo "renamed"

CODE="$(curl -sS -o /dev/null -w '%{http_code}' -H "$AUTH" -X DELETE "$BASE/server/$UUID")"
[ "$CODE" = 204 ] || { echo "delete returned $CODE" >&2; exit 1; }
! lxc info "up-${UUID:0:8}" >/dev/null 2>&1 || { echo "instance still exists" >&2; exit 1; }
lxc info agent-test >/dev/null
echo "SMOKE OK"
