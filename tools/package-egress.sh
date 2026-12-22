#!/usr/bin/env bash
# Independent of the node Agent. No enrollment data in the public binaries.
set -euo pipefail
cd "$(dirname "$0")/../apps/egress"
installer="$PWD/../../tools/install-egress.sh"
out="$PWD/../web/dist/downloads/egress"
mkdir -p "$out"
for arch in amd64 arm64; do
  CGO_ENABLED=0 GOOS=linux GOARCH="$arch" go build -mod=readonly -trimpath \
    -ldflags="-s -w" -o "$out/pp-egress-linux-$arch" .
done
install -m 644 "$(go list -m -f '{{.Dir}}' github.com/gorilla/websocket)/LICENSE" "$out/LICENSE.txt"
cd "$out"
if command -v sha256sum >/dev/null; then
  sha256sum pp-egress-linux-* > SHA256SUMS
else
  shasum -a 256 pp-egress-linux-* > SHA256SUMS
fi
sed -e "s/@AMD64@/$(awk '/amd64/{print $1}' SHA256SUMS)/" \
    -e "s/@ARM64@/$(awk '/arm64/{print $1}' SHA256SUMS)/" \
    "$installer" > install.sh
