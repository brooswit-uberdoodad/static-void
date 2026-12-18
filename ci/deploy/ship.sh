#!/usr/bin/env bash
# CI side of a deploy: stream build.tgz to the site's restricted deploy account,
# whose forced command is receiver/static-void-receive.
# usage: ship.sh          deploy build.tgz
#        ship.sh verify   check on the server itself that GITHUB_SHA is live
# (needs LINODE_HOST, LINODE_USER, GITHUB_SHA, ~/.ssh/deploy)
set -euo pipefail
: "${LINODE_HOST:?}" "${LINODE_USER:?}" "${GITHUB_SHA:?}"
[[ $GITHUB_SHA =~ ^[0-9a-f]{40}$ ]] || { echo "bad GITHUB_SHA" >&2; exit 1; }
action=${1:-deploy}
case $action in
  deploy) input=build.tgz ;;
  verify) input=/dev/null ;;
  *) echo "usage: ship.sh [deploy|verify]" >&2; exit 1 ;;
esac
ssh -i ~/.ssh/deploy -o BatchMode=yes -o StrictHostKeyChecking=yes -o IdentitiesOnly=yes \
  -o ConnectTimeout=30 -T "$LINODE_USER@$LINODE_HOST" "$action $GITHUB_SHA" < "$input"
