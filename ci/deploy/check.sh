#!/usr/bin/env bash
# After a deploy: the landing page, the new build and its database must answer.
# usage: check.sh SITE_HOST [DATABASE]
set -euo pipefail
site=${1:?site host}; db=${2:-${site%%.*}}; sha=${GITHUB_SHA:?}
get() { curl -fsS --retry 5 --retry-delay 3 --retry-all-errors -m 30 "$@"; }
get "https://$site/" | grep -q "/versions/$sha/game/" || { echo "landing page on $site does not point at $sha" >&2; exit 1; }
get -o /dev/null "https://$site/versions/$sha/game/index.html"
route=$(get "https://$site/versions/$sha/game/online.route")
[[ $route == "/v1/database/$db/subscribe" ]] || { echo "unexpected online.route: $route" >&2; exit 1; }
get -o /dev/null "https://$site/v1/database/$db/schema?version=9"
echo "$site is serving $sha"
