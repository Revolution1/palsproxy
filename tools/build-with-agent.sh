#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# Workers Builds can check out the production branch without its release tag.
# Resolve only that tag and require the exact commit before packaging either part.
if [[ ${WORKERS_CI_BRANCH:-} == production && ${INSTANCE_BRANCH:-} == production && -z ${INSTANCE_RELEASE:-} ]]; then
  tag="v$(node --input-type=module -e 'import {panelVersion} from "./tools/release.mts"; console.log(panelVersion)')"
  if ! git show-ref --verify --quiet "refs/tags/$tag"; then
    git fetch --no-tags --depth=1 https://github.com/Revolution1/palsproxy.git "refs/tags/$tag:refs/tags/$tag"
  fi
  [[ $(git rev-parse "refs/tags/$tag^{commit}") == "$(git rev-parse HEAD)" ]] || {
    echo "Production HEAD does not match $tag. Check the release or INSTANCE_RELEASE." >&2
    exit 1
  }
fi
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
# Existing Agents fetch the flat path. New installs and upgrades pin the digest.
for arch in amd64 arm64; do
  file="palsproxy-agent-linux-$arch.tar.gz"
  digest=$(awk -v name="$file" '$2 == name {print $1}' "$dest/SHA256SUMS")
  [[ $digest =~ ^[0-9a-f]{64}$ ]]
  mkdir -p "$dest/sha256/$digest"
  cp "$dest/$file" "$dest/sha256/$digest/$file"
done
