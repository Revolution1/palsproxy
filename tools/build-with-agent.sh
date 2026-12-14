#!/usr/bin/env bash
set -euo pipefail
sha=(sha256sum)
if ! command -v sha256sum >/dev/null; then sha=(shasum -a 256); fi
cd "$(dirname "$0")/.."
version=dev-$(git rev-parse HEAD | cut -c1-12)
bash tools/package-agent.sh "$version"
dir="apps/agent/bin/$version"
sed -e "s/@AMD64@/$(awk '/amd64/{print $1}' "$dir/SHA256SUMS")/" \
    -e "s/@ARM64@/$(awk '/arm64/{print $1}' "$dir/SHA256SUMS")/" \
    tools/install-agent.sh > "$dir/install.sh"
VITE_AGENT_INSTALL_SHA=$("${sha[@]}" "$dir/install.sh" | cut -d' ' -f1) pnpm run build:web
dest=apps/web/dist/downloads/agent
mkdir -p "$dest"
cp "$dir"/{install.sh,SHA256SUMS,palsproxy-agent-linux-amd64.tar.gz,palsproxy-agent-linux-arm64.tar.gz} "$dest/"
