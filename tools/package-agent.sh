#!/usr/bin/env bash
# Run from a Git checkout. Build locally only, never upload artifacts.
set -euo pipefail
sha=(sha256sum)
if ! command -v sha256sum >/dev/null; then sha=(shasum -a 256); fi
cd "$(dirname "$0")/.."
revision=$(git rev-parse HEAD)
version=${1:-dev-${revision:0:12}}
[[ $version =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]*$ ]] || exit 2
out="$PWD/apps/agent/bin/$version"
mkdir -p "$out"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
cp -R docs/third-party "$stage/third-party"
cp apps/agent/third_party/LOCAL-PATCHES.md "$stage/"
printf '%s\n' "$revision" > "$stage/REVISION"
for arch in amd64 arm64; do
  (cd apps/agent && CGO_ENABLED=0 GOOS=linux GOARCH="$arch" go build -mod=readonly -trimpath \
    -ldflags="-s -w -X main.version=$version" -o "$stage/palsproxy-agent" ./cmd/palsproxy-agent)
  COPYFILE_DISABLE=1 tar -czf "$out/palsproxy-agent-linux-$arch.tar.gz" -C "$stage" \
    palsproxy-agent REVISION LOCAL-PATCHES.md third-party
done
cd "$out"
"${sha[@]}" palsproxy-agent-linux-{amd64,arm64}.tar.gz > SHA256SUMS
"${sha[@]}" -c SHA256SUMS
printf '%s\n' "$out"
