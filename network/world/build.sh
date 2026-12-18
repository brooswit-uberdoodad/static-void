#!/usr/bin/env bash
# Offline, opt-in build only: copy the locked hosted dependencies, not its game schema.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
out=${1:?new absolute path}
sdk=${SPACETIMEDB_283:?}
deps=${STATIC_VOID_SDK_ROOT:?}
mono=${UNITY_MONO:?}
[[ $out == /* && ! -e $out ]]
mkdir "$out"
mkdir "$out/src" "$out/client"
cp observe.ts "$out/observe.txt"
cp observeV1.ts "$out/observeV1.txt"
cp ../hosted/{package.json,package-lock.json,tsconfig.json} "$out/"
cp {index,terrain,structures}.ts "$out/src/"
printf '%s  %s\n' e0f306bfa1e5e09c4243b8bc6075a6a390135830c9df600002fc986823c2f32a "$sdk/spacetimedb-cli" \
 d53ce792f9fa4a6ff3bca3831c67e5451f5fa45f8489e1d4f0f500bb7b15fd44 "$sdk/spacetimedb-standalone" | sha256sum -c -
node -e 'for(const [key,v] of Object.entries(require("../hosted/package.json").dependencies)) if(require(process.argv[1]+"/"+key+"/package.json").version!==v)throw Error("Dependency mismatch")' "$deps"
case "${2:-}" in
  '') cp survey.ts "$out/src/" ;;
  --town) node town.cjs "$out/src/survey.ts" ;;
  --structure) [[ $# == 3 ]] || exit 2; node town.cjs "$out/src/survey.ts" --structure "$3" ;;
  *) echo "Expected optional --town or --structure NAME.json" >&2; exit 2 ;;
esac
"$mono/bin/mono" "$mono/lib/mono/4.5/mcs.exe" -out:"$out/ExportGrid.exe" \
 ../../Packages/com.brooswit.staticvoid/Runtime/SeededDungeonGenerator.cs ../hosted/ExportGrid.cs
for i in 1 2 3; do
  "$mono/bin/mono" "$out/ExportGrid.exe" "$i" 15 15 5 > "$out/src/map$i.ts"
done
cp layouts.ts "$out/src/"
catalog=../../Packages/com.brooswit.staticvoid/Samples~/WorldSurvey/Tiles.json
node -e 'const fs=require("node:fs"), b=fs.readFileSync(process.argv[1])
const hash=require("node:crypto").createHash("sha256").update(b).digest("hex")
fs.writeFileSync(process.argv[2],"export const hash="+JSON.stringify(hash)+";\nexport const catalog="+JSON.stringify(JSON.parse(b))+";\n",{flag:"wx"})' "$catalog" "$out/src/catalog.ts"
timeout -k 2 60 bwrap --unshare-net --unshare-pid --die-with-parent --clearenv \
 --ro-bind /usr /usr --ro-bind /lib /lib --ro-bind /lib64 /lib64 --ro-bind /bin /bin \
 --proc /proc --dev /dev --tmpfs /tmp --bind "$out" /work --ro-bind "$deps" /work/node_modules \
 --ro-bind "$sdk/spacetimedb-cli" /cli --ro-bind "$sdk/spacetimedb-standalone" /extractor \
 --setenv HOME /tmp --setenv PATH /usr/local/bin:/usr/bin:/bin --chdir /work \
 /bin/bash -ec 'node node_modules/typescript/bin/tsc --noEmit
 /cli --root-dir /tmp/cli build --module-path /work
 SPACETIMEDB_SCHEMA_EXTRACTOR=/extractor /cli --root-dir /tmp/cli generate --lang typescript --js-path /work/dist/bundle.js --out-dir /work/client
 cp observe.txt client/observe.ts
 cp observeV1.txt client/observeV1.ts
 node node_modules/typescript/bin/tsc --skipLibCheck --strict --target es2020 --module commonjs --outDir /work/check src/survey.ts
 node node_modules/typescript/bin/tsc --skipLibCheck --strict --target es2020 --module es2020 --moduleResolution bundler --outDir /work/js client/observe.ts client/observeV1.ts'
sha256sum "$out/dist/bundle.js"
