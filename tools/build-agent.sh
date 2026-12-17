#!/usr/bin/env bash
# Build from a standalone, vendored Agent source distribution.
set -euo pipefail
[[ $# == 2 && ($1 == amd64 || $1 == arm64) ]] || { echo "Usage: bash tools/build-agent.sh amd64|arm64 OUTPUT" >&2; exit 2; }
output=$2
[[ $output == /* ]] || output="$PWD/$output"
cd "$(dirname "$0")/../apps/agent"
version=$(sed -n 's/^ *"version": *"\([a-zA-Z0-9._-]*\)".*/\1/p' release.json)
[[ -n $version && -f vendor/modules.txt ]] || { echo "Expected an extracted Agent source archive" >&2; exit 2; }
CGO_ENABLED=0 GOOS=linux GOARCH="$1" GOWORK=off go build -mod=vendor -buildvcs=false -trimpath \
  -ldflags="-s -w -X main.version=$version" -o "$output" ./cmd/palsproxy-agent
