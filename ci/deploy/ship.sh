#!/usr/bin/env bash
# CI side of a deploy: stream build.tgz to the site's restricted deploy account,
# whose forced command is receiver/static-void-receive.
# usage: ship.sh   (needs LINODE_HOST, LINODE_USER, GITHUB_SHA, ~/.ssh/deploy, build.tgz)
set -euo pipefail
: "${LINODE_HOST:?}" "${LINODE_USER:?}" "${GITHUB_SHA:?}"
[[ $GITHUB_SHA =~ ^[0-9a-f]{40}$ ]] || { echo "bad GITHUB_SHA" >&2; exit 1; }
ssh -i ~/.ssh/deploy -o BatchMode=yes -o StrictHostKeyChecking=yes -o IdentitiesOnly=yes \
  -o ConnectTimeout=30 -T "$LINODE_USER@$LINODE_HOST" "deploy $GITHUB_SHA" < build.tgz
