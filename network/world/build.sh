#!/usr/bin/env bash
# Offline build of the world server module and its generated client, from locked dependencies.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
out=${1:?new absolute path}
[[ $# == 1 ]] || { echo 'Expected one argument: a new absolute output path' >&2; exit 2; }
sdk=${SPACETIMEDB_283:?}
deps=${STATIC_VOID_SDK_ROOT:?}
[[ $out == /* && ! -e $out ]]
mkdir "$out"
mkdir "$out/src" "$out/client"
cp observe.ts "$out/observe.txt"
cp observeV1.ts "$out/observeV1.txt"
cp {package.json,package-lock.json,tsconfig.json} "$out/"
# A game supplies its own rules, world pack and tile catalog as absolute paths:
# STATIC_VOID_RULES=rules.ts STATIC_VOID_WORLD=world.json STATIC_VOID_CATALOG=Tiles.json
# Each defaults to the engine's sample. Or STATIC_VOID_ANY_GAME=1 builds the one
# world server that every game can be put in front of (any-game.cjs).
any=${STATIC_VOID_ANY_GAME:-}
[[ -z "$any" || "$any" == 1 ]] || { echo 'STATIC_VOID_ANY_GAME can only be 1' >&2; exit 2; }
for input in STATIC_VOID_RULES STATIC_VOID_WORLD STATIC_VOID_CATALOG; do
  file=${!input:-}
  [[ -z "$file" ]] || [[ "$file" == /* && -f "$file" && ! -L "$file" ]] || { echo "$input must be an absolute plain file" >&2; exit 2; }
done
printf '%s  %s\n' e0f306bfa1e5e09c4243b8bc6075a6a390135830c9df600002fc986823c2f32a "$sdk/spacetimedb-cli" \
 d53ce792f9fa4a6ff3bca3831c67e5451f5fa45f8489e1d4f0f500bb7b15fd44 "$sdk/spacetimedb-standalone" | sha256sum -c -
node -e 'for(const [key,v] of Object.entries(require("./package.json").dependencies)) if(require(process.argv[1]+"/"+key+"/package.json").version!==v)throw Error("Dependency mismatch")' "$deps"
node stage.cjs "$out" ${any:+--any-game} ${STATIC_VOID_RULES:+--rules "$STATIC_VOID_RULES"} \
  ${STATIC_VOID_WORLD:+--world "$STATIC_VOID_WORLD"} ${STATIC_VOID_CATALOG:+--catalog "$STATIC_VOID_CATALOG"}
# What reads the finished module needs a game to be in it. The tables are the same whichever it is.
: > "$out/game.js"
[[ -z "$any" ]] || NODE_PATH="$deps" node any-game.cjs > "$out/game.js"
timeout -k 2 60 bwrap --unshare-net --unshare-pid --die-with-parent --clearenv \
 --ro-bind /usr /usr --ro-bind /lib /lib --ro-bind /lib64 /lib64 --ro-bind /bin /bin \
 --proc /proc --dev /dev --tmpfs /tmp --bind "$out" /work --ro-bind "$deps" /work/node_modules \
 --ro-bind "$sdk/spacetimedb-cli" /cli --ro-bind "$sdk/spacetimedb-standalone" /extractor \
 --setenv HOME /tmp --setenv PATH /usr/local/bin:/usr/bin:/bin --chdir /work \
 /bin/bash -ec 'node node_modules/typescript/bin/tsc --noEmit
 /cli --root-dir /tmp/cli build --module-path /work
 cat game.js dist/bundle.js > /tmp/module.js
 SPACETIMEDB_SCHEMA_EXTRACTOR=/extractor /cli --root-dir /tmp/cli generate --lang typescript --js-path /tmp/module.js --out-dir /work/client
 cp observe.txt client/observe.ts
 cp observeV1.txt client/observeV1.ts
 node node_modules/typescript/bin/tsc --skipLibCheck --strict --target es2020 --module commonjs --outDir /work/check src/survey.ts src/walk.ts src/items.ts src/arrow.ts src/impact.ts src/sweep.ts src/projectile.ts
 node -e "require(\"vm\").runInThisContext(require(\"fs\").readFileSync(\"/work/game.js\",\"utf8\"));require(\"/work/check/survey.js\")"
 node node_modules/typescript/bin/tsc --skipLibCheck --strict --target es2020 --module es2020 --moduleResolution bundler --outDir /work/js client/observe.ts client/observeV1.ts'
sha256sum "$out/dist/bundle.js"
