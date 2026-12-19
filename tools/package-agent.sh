#!/usr/bin/env bash
# Run from a Git checkout. Build locally only, never upload artifacts.
set -euo pipefail
sha=(sha256sum)
if ! command -v sha256sum >/dev/null; then sha=(shasum -a 256); fi
cd "$(dirname "$0")/.."
revision=$(git rev-parse HEAD)
version=$(node tools/agent-version.mjs)
case "${1:-}" in
  --standalone)
    channel=$(node --input-type=module -e 'import {agentBuildInfo} from "./tools/release.mts"; console.log(agentBuildInfo().channel)')
    out="$PWD/apps/agent/bin/standalone/$version" ;;
  "")
    channel=$(node --input-type=module -e 'import {buildInfo} from "./tools/release.mts"; console.log(buildInfo(true).channel)')
    out="$PWD/apps/agent/bin/$version" ;;
  *) echo "Usage: bash tools/package-agent.sh [--standalone]" >&2; exit 2 ;;
esac
[[ $version =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]*$ ]] || exit 2
mkdir -p "$out"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
cp LICENSE NOTICE.md apps/agent/COPYING apps/agent/SOURCE.md "$stage/"
cp -R docs/third-party "$stage/third-party"
cp apps/agent/third_party/LOCAL-PATCHES.md "$stage/"
printf '%s\n' "$revision" > "$stage/REVISION"
# Untracked inputs would change the version digest but be absent from the distribution.
if [[ -n $(git ls-files --others --exclude-standard -- apps/agent/{cmd,internal,third_party,go.mod,go.sum,release.json}) ]]; then
  echo "Review and track new Agent source files before packaging" >&2
  exit 1
fi
# Ship exactly the source tree used to build the binaries, including Go replacements.
mkdir -p "$stage/tools"
cp tools/{build-agent,install-agent}.sh "$stage/tools/"
git ls-files -z -- apps/agent/{cmd,internal,third_party,go.mod,go.sum,release.json} |
  COPYFILE_DISABLE=1 tar --no-xattrs -cf - --null -T - | tar -xf - -C "$stage"
(cd "$stage/apps/agent" && GOWORK=off go mod vendor)
bash tools/archive.sh "$out/palsproxy-agent-source.tar.gz" -C "$stage" \
  apps tools LICENSE COPYING NOTICE.md SOURCE.md REVISION third-party
for arch in amd64 arm64; do
  bash "$stage/tools/build-agent.sh" "$arch" "$stage/palsproxy-agent"
  bash tools/archive.sh "$out/palsproxy-agent-linux-$arch.tar.gz" -C "$stage" \
    palsproxy-agent REVISION LICENSE COPYING NOTICE.md SOURCE.md LOCAL-PATCHES.md third-party
done
installer="$PWD/tools/install-agent.sh"
cd "$out"
"${sha[@]}" palsproxy-agent-linux-{amd64,arm64}.tar.gz palsproxy-agent-source.tar.gz > SHA256SUMS
"${sha[@]}" -c SHA256SUMS
printf '{"version":"%s","channel":"%s","commit":"%s","sha256":{"amd64":"%s","arm64":"%s","source":"%s"}}\n' \
  "$version" "$channel" "$revision" "$(awk '/amd64/{print $1}' SHA256SUMS)" "$(awk '/arm64/{print $1}' SHA256SUMS)" "$(awk '/source/{print $1}' SHA256SUMS)" > release.json
sed -e "s/@AMD64@/$(awk '/amd64/{print $1}' SHA256SUMS)/" \
    -e "s/@ARM64@/$(awk '/arm64/{print $1}' SHA256SUMS)/" \
    "$installer" > install.sh
printf '%s\n' "$out"
