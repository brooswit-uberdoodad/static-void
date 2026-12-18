#!/usr/bin/env bash
set -euo pipefail
[[ $# == 5 || $# == 6 || ( $# == 7 && ( $7 == --private-lan-topology || $7 == --private-lan-objective ) ) ]] || { echo "usage: build.sh ABS_OUTPUT SEED WIDTH HEIGHT ROOM_COUNT [ABS_GAME_RULES_TS [--private-lan-topology|--private-lan-objective]]" >&2; exit 64; }
cd "$(dirname "$0")"
mono=${UNITY_MONO:?}
sdk=${SPACETIMEDB_283:?}
deps=${STATIC_VOID_SDK_ROOT:?}
work=${1:?new absolute output directory}
[[ "$work" == /* ]]
mkdir "$work"
printf '%s  %s\n' e0f306bfa1e5e09c4243b8bc6075a6a390135830c9df600002fc986823c2f32a "$sdk/spacetimedb-cli" | sha256sum -c -
node -e 'const root=process.argv[1];for(const [pkg,v] of Object.entries(require("./package.json").dependencies))if(require(root+"/"+pkg+"/package.json").version!==v)throw Error("Dependency mismatch")' "$deps"
cp -R src package.json package-lock.json tsconfig.json "$work/"
if [[ $# -ge 6 ]]; then
  [[ "$6" == /* && -f "$6" && ! -L "$6" ]]
  cp "$6" "$work/src/rules.ts"
fi
"$mono/bin/mono" "$mono/lib/mono/4.5/mcs.exe" -out:"$work/ExportGrid.exe" ../../Packages/com.brooswit.staticvoid/Runtime/SeededDungeonGenerator.cs ExportGrid.cs
"$mono/bin/mono" "$work/ExportGrid.exe" "$2" "$3" "$4" "$5" > "$work/src/layout.ts"
if [[ $# == 7 ]]; then
  node --input-type=module -e 'import {bindHost} from "../lan-topology.mjs"; bindHost(process.argv[1], process.argv[2] === "--private-lan-objective")' "$work/src" "$7"
fi
bwrap --unshare-net --unshare-pid --die-with-parent --clearenv --dev /dev --proc /proc --tmpfs /tmp \
  --ro-bind /usr /usr --ro-bind /etc /etc --ro-bind /lib /lib --ro-bind /lib64 /lib64 --ro-bind /bin /bin \
  --bind "$work" /work --ro-bind "$deps" /work/node_modules \
  --ro-bind "$sdk/spacetimedb-cli" /cli --setenv PATH /usr/local/bin:/usr/bin:/bin --chdir /work \
  /bin/bash -ec 'node node_modules/typescript/bin/tsc --noEmit
  node node_modules/typescript/bin/tsc --skipLibCheck --target es2020 --module commonjs --outDir /work/grid-check src/grid.ts
  /cli --root-dir /tmp/cli build --module-path /work'
node -e 'const g=require(process.argv[1]);if(g.seed!==Number(process.argv[2])||!g.safe(g.spawn.x,g.spawn.y))throw Error("Invalid generated grid")' "$work/grid-check/grid.js" "$2"
sha256sum "$work/dist/bundle.js"
