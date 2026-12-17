#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# A panel-only release must not interrupt existing proxy connections.
bash tools/package-agent.sh
version=$(node --input-type=module -e 'import {agentVersion} from "./tools/release.mts"; console.log(agentVersion)')
dir="apps/agent/bin/$version"
sed -e "s/@AMD64@/$(awk '/amd64/{print $1}' "$dir/SHA256SUMS")/" \
    -e "s/@ARM64@/$(awk '/arm64/{print $1}' "$dir/SHA256SUMS")/" \
    tools/install-agent.sh > "$dir/install.sh"
VITE_BUNDLED_AGENT=1 pnpm run build:web
dest=apps/web/dist/downloads/agent
mkdir -p "$dest"
cp "$dir"/{install.sh,SHA256SUMS,release.json,palsproxy-agent-source.tar.gz,palsproxy-agent-linux-amd64.tar.gz,palsproxy-agent-linux-arm64.tar.gz} "$dest/"
