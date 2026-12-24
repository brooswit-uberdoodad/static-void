#!/usr/bin/env bash
# Targeted offline check. Reuse the generated catalog source from build.sh.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
sourceDir=${1:?existing absolute path to world module build or --seam-retry}
data=${UNITY_DATA:?Editor/Data}
export NODE_PATH=${STATIC_VOID_SDK_ROOT:?locked node_modules}
out=$(mktemp -d "${TMPDIR:?private scratch}/prediction.XXXXXXXX")
export TMPDIR="$out" DOTNET_CLI_HOME="$out" DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_SKIP_FIRST_TIME_EXPERIENCE=1
pkg=Packages/com.brooswit.staticvoid
sample="$pkg/Samples~/WorldSurvey"
if [[ "$sourceDir" == --seam-retry ]]; then
  [[ $# == 1 ]] || exit 2
  # Standalone synthetic collision replay; no generated game inputs required.
  node network/world/stage.cjs "$out"
  cp tools/world/SeamFixture.ts "$out/src/catalog.ts"
  cp tools/world/SeamFixture.ts "$out/src/worlddata.ts"
else
  mkdir "$out/src"
  cp "$sourceDir"/src/*.ts "$out/src/"
fi
node "$NODE_PATH/typescript/bin/tsc" --skipLibCheck --strict --target es2020 --module commonjs --outDir "$out/check" "$out/src/survey.ts"
if [[ "$sourceDir" == --seam-retry ]]; then
  node network/world/shared-window.test.cjs "$out"
  node network/world/seam-retry.test.cjs "$out" > "$out/attempts.json"
  checks=(tools/world/SeamRetry.cs)
  inputs=("$out/attempts.json")
else
  inputs=("$out/Frame.json" "$sample/Tiles.json" "$out/attempts.json")
  node network/world/session.test.cjs "$out"
  node -e 'const {createHash} = require("node:crypto"), fs = require("node:fs"), assert = require("node:assert/strict")
  const fixture = require("./tools/world/replay.json")
  for (const [i,pin] of [fixture.frameSha256,fixture.catalogSha256].entries())
    assert.equal(createHash("sha256").update(fs.readFileSync(process.argv[1+i])).digest("hex"),pin)
  ' "$out/Frame.json" "$sample/Tiles.json"
  case "${2:-}" in
    --v1)
      # Bind this result to the exact source, codegen and client compiled by build.sh.
      for f in "$out"/src/*.ts "$out"/check/*.js; do
        cmp "$f" "$sourceDir/${f#"$out/"}"
      done
      mkdir "$out/js"
      for f in observe observeV1; do
        cmp "network/world/$f.ts" "$sourceDir/client/$f.ts"
        cp "$sourceDir/js/$f.js" "$out/js/"
      done
      node --experimental-default-type=module network/world/observe.test.mjs "$out"
      # The callback harness also imports CommonJS. Mark only the adapter as ESM.
      mv "$out/js/observeV1.js" "$out/js/observeV1.mjs"
      node network/world/observeV1.test.mjs "$out" "$out/attempts.json"
      checks=("$sample/SurveyPredictionV1.cs" tools/world/ConfirmChecks.cs)
      ;;
    '')
      node network/world/prediction.test.cjs "$out" > "$out/attempts.json"
      checks=(tools/world/PredictionChecks.cs)
      ;;
    *) exit 2 ;;
  esac
fi

# Compile the real receiver types and sampler against Unity assemblies, not stubs.
mono="$data/MonoBleedingEdge"
managed="$data/Managed/UnityEngine"
lib="$mono/lib/mono/4.5"
refs=()
for dll in "$lib"/{mscorlib,System,System.Core,System.Web.Extensions,Facades/netstandard}.dll \
           "$managed"/UnityEngine.{CoreModule,PhysicsModule,JSONSerializeModule}.dll; do
  refs+=("-r:$dll")
done
# GridReplay and StreamedWorld, and every runtime file those two need to compile.
runtime=("$pkg"/Runtime/{GridReplay,StreamedWorld,StreamedTowns,TileShapes,TownBlocks,GroundCut,FarMesh,OwnedMesh}.cs \
         "$pkg"/Runtime/StaticVoid{Aim,Walk,SessionContracts}.cs)
"$data/NetCoreRuntime/dotnet" "$data/DotNetSdkRoslyn/csc.dll" -nologo -noconfig -nostdlib -langversion:9.0 \
  -nowarn:0649 -out:"$out/check.exe" "${refs[@]}" "${runtime[@]}" \
  "$sample/GridPrediction.cs" tools/world/PredictionCoverage.cs "${checks[@]}"
MONO_PATH="$managed" "$mono/bin/mono" "$out/check.exe" "${inputs[@]}"
if [[ "$sourceDir" == --seam-retry ]]; then
  printf 'Synthetic seam evidence: %s\n' "$out"
else
  # Both normal modes require parity. Use a separate scratch child so the
  # synthetic inputs never replace the normal frame, catalog or V1 trace.
  bash tools/world/prediction.sh --seam-retry
  printf 'Offline evidence: %s\n' "$out"
fi
