#!/bin/sh
# Runs before every start of mcloud-agent (ExecStartPre in mcloud-agent.service). After an update the
# agent writes update-pending; each start that never reached "healthy" adds one, and on the fourth
# start the previous binary is put back. A healthy agent removes the marker after 30 seconds.
BIN="${MCLOUD_AGENT_BIN:-/var/lib/mcloud/bin/mcloud-agent}"
MARK="${MCLOUD_AGENT_DIR:-/var/lib/mcloud/agent}/update-pending"
[ -f "$MARK" ] || exit 0
n="$(cat "$MARK" 2>/dev/null)"
case "$n" in ''|*[!0-9]*) n=0 ;; esac
if [ "$n" -ge 3 ]; then
  if [ -f "$BIN.previous" ]; then
    # Remember the rejected binary so the same release is never installed again from an offer.
    sha256sum "$BIN" 2>/dev/null | cut -d' ' -f1 >> "${MCLOUD_AGENT_DIR:-/var/lib/mcloud/agent}/update-rejected" || true
    mv -f "$BIN.previous" "$BIN"
    echo "mcloud-agent: the update did not start 3 times; restored the previous version" >&2
  fi
  rm -f "$MARK"
  exit 0
fi
echo $((n + 1)) > "$MARK"
exit 0
