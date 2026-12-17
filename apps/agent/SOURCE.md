# PalsProxy Agent source and build instructions

LICENSE covers original PalsProxy code under MIT. The combined Agent executable is distributed under GPL-3.0-or-later. See COPYING and NOTICE.md in the archive.

Get palsproxy-agent-source.tar.gz next to the Linux downloads in the same release or under /downloads/agent/ on the distributing site. Check its SHA-256 against the corresponding SHA256SUMS when available. Keep the matching source with the binaries when mirroring or archiving a release.

Extract into a new directory. From its root, with Bash and the Go toolchain specified in apps/agent/go.mod installed, run either or both commands.

```bash
GOPROXY=off bash tools/build-agent.sh amd64 ./agent-amd64
GOPROXY=off bash tools/build-agent.sh arm64 ./agent-arm64
```

The scripts read the version from apps/agent/release.json. They use the included vendor tree, local replacements, Linux and CGO_ENABLED=0. REVISION records the base Git revision. See apps/agent/third_party/LOCAL-PATCHES.md for changes and third-party/NOTICE.txt for the license index. The release installer uses two SHA-256 placeholders in tools/install-agent.sh. To distribute modified binaries, rebuild the archives with palsproxy-agent first and replace @AMD64@ and @ARM64@ with the new archive hashes. Keep install scripts, manifests and archives together. Only run the installer on a machine you administer with your own pairing token.
