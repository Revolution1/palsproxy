#!/usr/bin/env bash
# Run alongside main CI. Never push, migrate a database, or upload a Worker.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
repo=Revolution1/palsproxy
fail() { echo "$*" >&2; exit 1; }
commit=$(git rev-parse --verify HEAD)
check_checkout() {
  for url in "$(git remote get-url origin)" "$(git remote get-url --push origin)"; do
    case "$url" in
      "https://github.com/$repo"|"https://github.com/$repo.git"|"git@github.com:$repo.git") ;;
      *) fail "Expected the upstream origin" ;;
    esac
  done
  test ! -e pp.site.lock.json || fail "Upstream preflight requires pp.lock.json only"
  git ls-files --error-unmatch pp.lock.json >/dev/null
  local changes
  changes=$(git status --porcelain)
  test -z "$changes" && test "$(git rev-parse HEAD)" = "$commit" || fail "Checkout changed or dirty"
  git fetch --quiet origin refs/heads/main:refs/remotes/origin/main refs/heads/production:refs/remotes/origin/production
  git merge-base --is-ancestor "$commit" origin/main || fail "Commit is not on main"
  git merge-base --is-ancestor origin/production "$commit" || fail "Production cannot fast-forward"
}

check_checkout
# The local preview needs no CI credentials or production secrets.
pnpm build --locked
pnpm run deploy --locked --dry-run

query="repos/$repo/actions/workflows/ci.yml/runs?branch=main&event=push&head_sha=$commit&per_page=1"
while true; do
  state=$(gh api "$query" --jq '.workflow_runs[0] | select(. != null) | [.id, (.conclusion // .status)] | @tsv')
  test -n "$state" || fail "No main CI run for $commit"
  read -r run result <<< "$state"
  case "$result" in
    success) break ;;
    in_progress|queued|pending|waiting|requested)
      if [[ "${waiting:-}" != "$run" ]]; then
        echo "Waiting for main CI run $run ($commit)"
        waiting=$run
      fi
      sleep 5 ;;
    *) fail "Main CI run $run ended with $result" ;;
  esac
done
verified=$(gh api "repos/$repo/actions/runs/$run/jobs?filter=latest" \
  --jq '.jobs[] | select(.name == "verify" and .conclusion == "success") | .head_sha')
test "$verified" = "$commit" || fail "Missing successful verify for $commit"
check_checkout
echo "Preflight passed for $commit (main run $run). Production unchanged."
