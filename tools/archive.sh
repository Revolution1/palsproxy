#!/usr/bin/env bash
# Do not distribute the build account name, UID, or extended attributes.
set -euo pipefail
owner=(--owner=0 --group=0 --numeric-owner)
if [[ $(tar --version) == *bsdtar* ]]; then
  owner=(--uid 0 --gid 0 --uname root --gname root)
fi
COPYFILE_DISABLE=1 tar --no-xattrs "${owner[@]}" -czf "$@"
