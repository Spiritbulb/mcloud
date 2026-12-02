#!/bin/sh
# Builds the release binary: ./build.sh <version>. Writes bin/mcloud-agent-linux-x64 and its
# .sha256, and fails if the binary is 15 MB or more (docs/server-agent.md, Release process).
set -eu
cd "$(dirname "$0")"
version="${1:?usage: build.sh <version>}"
mkdir -p bin
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags "-s -w -X main.version=${version}" \
  -o bin/mcloud-agent-linux-x64 ./cmd/mcloud-agent
size=$(wc -c < bin/mcloud-agent-linux-x64)
limit=$((15 * 1024 * 1024))
if [ "$size" -ge "$limit" ]; then
  echo "binary is $size bytes, over the 15 MB limit" >&2
  exit 1
fi
(cd bin && sha256sum mcloud-agent-linux-x64 > mcloud-agent-linux-x64.sha256)
echo "built $version: $size bytes"
