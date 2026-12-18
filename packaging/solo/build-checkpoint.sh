#!/usr/bin/env bash
# Private compiler only. Never generate/publish, start a server, or feed a launcher.
set -euo pipefail
umask 077
[[ $# == 3 && $1 = /* && $2 = /* && $3 = /* ]] || exit 64
out=$1 deps=$2 cli=$3
cd "$(dirname "$0")"
printf '%s  %s\n' e0f306bfa1e5e09c4243b8bc6075a6a390135830c9df600002fc986823c2f32a "$cli" |
  sha256sum --status -c -
node -e 'for (const [pkg,v] of [["spacetimedb","2.8.3"],["typescript","5.6.3"]])
  if (require(process.argv[1]+"/"+pkg+"/package.json").version!==v) process.exit(1)' "$deps"
mkdir "$out"
mkdir "$out/src"
cp ../../network/hosted/{package.json,package-lock.json,tsconfig.json} "$out/"
cp slot.ts supervisor.ts transaction.ts "$out/src/"
cp checkpoint-module.ts "$out/src/index.ts"
# The main/renderer, multiplayer schema and product settings are not inputs.
bwrap --unshare-net --unshare-pid --die-with-parent --clearenv \
  --ro-bind /usr /usr --ro-bind /lib /lib --ro-bind /lib64 /lib64 --ro-bind /bin /bin \
  --proc /proc --dev /dev --tmpfs /tmp --bind "$out" /module \
  --ro-bind "$deps" /module/node_modules --ro-bind "$cli" /cli \
  --setenv HOME /tmp --setenv PATH /usr/local/bin:/usr/bin:/bin --chdir /module \
  /bin/bash -ec 'node node_modules/typescript/bin/tsc --noEmit
  timeout -k 1 20 /cli --root-dir /tmp/cli build --module-path /module'
[[ -s "$out/dist/bundle.js" && ! -L "$out/dist/bundle.js" ]]
sha256sum "$out/dist/bundle.js"
