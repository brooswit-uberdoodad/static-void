#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/../../.."
input=${1:?matching absolute world module build directory}
test "$input" = "${input#/}" && exit 1
live=tools/world/live
pkg=Packages/com.brooswit.staticvoid
sample="$pkg/Samples~/WorldSurvey"
export NODE_PATH=${STATIC_VOID_SDK_ROOT:?pinned SDK node_modules}
data=${UNITY_DATA:?Editor/Data}
out=$(mktemp -d "${TMPDIR:?private scratch}/survey-route.XXXXXXXX")
export TMPDIR="$out" DOTNET_CLI_HOME="$out" DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_SKIP_FIRST_TIME_EXPERIENCE=1
for f in index survey terrain structures wfc building pack rules; do cmp "network/world/$f.ts" "$input/src/$f.ts"; done
printf '%s  %s\n' 33ca699921b0bbaa195f0f34eccc8a44b2e9ede812fcb59e1719b9a4b6b67489 "$input/dist/bundle.js" \
  f65a4b9f718edd04c5921717a5632ac65dbd0ff7cc75577b929830c9e078a10e "$sample/Tiles.json" | sha256sum --strict --status -c -
node --test "$live/bridge.test.mjs"
node "$live/route.cjs" "$input" "$out/route.json"
mono="$data/MonoBleedingEdge"
managed="$data/Managed/UnityEngine"
lib="$mono/lib/mono/4.5"
refs=()
for dll in "$lib"/{mscorlib,System,System.Core,System.Web.Extensions,Facades/netstandard}.dll \
           "$managed"/UnityEngine.{CoreModule,PhysicsModule,JSONSerializeModule,IMGUIModule,InputLegacyModule}.dll; do
  refs+=("-r:$dll")
done
. tools/world/runtime-files.sh
runtime=()
for f in "${runtimeFiles[@]}"; do runtime+=("$pkg/Runtime/$f.cs"); done
"$data/NetCoreRuntime/dotnet" "$data/DotNetSdkRoslyn/csc.dll" -nologo -noconfig -nostdlib -langversion:9.0 \
  -nowarn:0649 -out:"$out/check.exe" "${refs[@]}" "${runtime[@]}" \
  -define:UNITY_WEBGL "$sample"/{GridPrediction,SurveyPredictionV1}.cs "$live"/{SurveyController,Route}.cs
MONO_PATH="$managed" "$mono/bin/mono" "$out/check.exe" "$out/route.json" "$sample/Tiles.json"
