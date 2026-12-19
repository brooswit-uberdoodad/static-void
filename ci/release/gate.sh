#!/usr/bin/env bash
# Release gate for the production job. Reads GitHub through `gh api`; changes nothing.
#
#   gate.sh run REPO WORKFLOW_FILE SHA
#     Prints the id of a successful push run of SHA whose staging job itself
#     concluded success and whose build artifacts are all present and unexpired.
#     A run that is green overall but skipped staging does not count.
#   gate.sh release REPO TAG DIST_DIR
#     Prints "immutable" or "mutable". For an immutable release, every file in
#     DIST_DIR must already be attached with the same name and SHA-256, because
#     nothing can be attached after publication.
set -euo pipefail

# The artifacts production deploys and attaches.
REQUIRED=(server server-packages web desktop-linux desktop-win32 desktop-darwin)

cmd=${1:?usage: gate.sh run|release ...}; shift
case $cmd in
  run)
    repo=${1:?repo}; file=${2:?workflow file}; sha=${3:?sha}
    runs=$(gh api "repos/$repo/actions/workflows/$file/runs?head_sha=$sha&event=push&status=success&per_page=20" \
      | jq -r '.workflow_runs[].id')
    [ -n "$runs" ] || { echo "::error::No successful main build of $sha. Release a commit that passed staging." >&2; exit 1; }
    for run in $runs; do
      staging=$(gh api "repos/$repo/actions/runs/$run/jobs?per_page=100" \
        | jq -r '[.jobs[] | select(.name | test("(^|/ )staging$")) | .conclusion] | first // "missing"')
      if [ "$staging" != success ]; then
        echo "Run $run: staging job $staging, not success" >&2; continue
      fi
      artifacts=$(gh api "repos/$repo/actions/runs/$run/artifacts?per_page=100")
      missing=()
      for name in "${REQUIRED[@]}"; do
        ok=$(jq -r --arg n "$name" '[.artifacts[] | select(.name == $n and .expired == false)] | length' <<<"$artifacts")
        [ "$ok" -gt 0 ] || missing+=("$name")
      done
      if [ ${#missing[@]} -gt 0 ]; then
        echo "Run $run: artifacts missing or expired: ${missing[*]}" >&2; continue
      fi
      echo "$run"; exit 0
    done
    echo "::error::No main build of $sha has a successful staging job and all its artifacts. Release a commit that passed staging recently." >&2
    exit 1 ;;
  release)
    repo=${1:?repo}; tag=${2:?tag}; dist=${3:?dist dir}
    release=$(gh api "repos/$repo/releases/tags/$tag")
    if [ "$(jq -r '.immutable // false' <<<"$release")" != true ]; then echo mutable; exit 0; fi
    bad=0
    for f in "$dist"/*; do
      name=$(basename "$f"); want="sha256:$(sha256sum "$f" | cut -d' ' -f1)"
      have=$(jq -r --arg n "$name" '[.assets[] | select(.name == $n) | .digest] | first // "missing"' <<<"$release")
      if [ "$have" != "$want" ]; then echo "::error::Immutable release $tag: $name is $have, expected $want" >&2; bad=1; fi
    done
    [ $bad = 0 ] || { echo "::error::Attach every download before publishing an immutable release." >&2; exit 1; }
    echo immutable ;;
  *) echo "usage: gate.sh run|release ..." >&2; exit 2 ;;
esac
