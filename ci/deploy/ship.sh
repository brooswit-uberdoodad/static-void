#!/usr/bin/env bash
# CI side of a deploy: copy build.tgz to the server and run remote-deploy.sh there.
# usage: ship.sh SITE_HOST   (needs LINODE_HOST, LINODE_USER, ~/.ssh/deploy, build.tgz)
set -euo pipefail
site=${1:?site host}
: "${LINODE_HOST:?}" "${LINODE_USER:?}" "${GITHUB_SHA:?}"
here=$(cd "$(dirname "$0")" && pwd)
target="$LINODE_USER@$LINODE_HOST"
ssh_opts=(-i ~/.ssh/deploy -o BatchMode=yes -o StrictHostKeyChecking=yes -o IdentitiesOnly=yes -o ConnectTimeout=30)
remote="/tmp/static-void-$site-$GITHUB_SHA.tgz"
scp "${ssh_opts[@]}" -q build.tgz "$target:$remote"
ssh "${ssh_opts[@]}" "$target" bash -s -- "$site" "$GITHUB_SHA" "$remote" < "$here/remote-deploy.sh"
