#!/usr/bin/env bash
# Use Unity's bundled compilers and reference assemblies only. No editor or play mode.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
data=${UNITY_DATA:?set UNITY_DATA to the installed Editor/Data directory}
out=$(mktemp -d "${TMPDIR:?choose a scratch volume}/world.XXXXXXXX")
export TMPDIR="$out" DOTNET_CLI_HOME="$out" DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_SKIP_FIRST_TIME_EXPERIENCE=1
mono="$data/MonoBleedingEdge"
rt=Packages/com.brooswit.staticvoid/Runtime
sample=Packages/com.brooswit.staticvoid/Samples~/WorldSurvey
mcs() { "$mono/bin/mono" "$mono/lib/mono/4.5/mcs.exe" -langversion:7.2 "$@"; }
bash network/world/build.sh "$out/module"
cp network/world/{structures,terrain}.test.cjs "$out/module/check/"
node "$out/module/check/terrain.test.cjs"
node "$out/module/check/structures.test.cjs"
echo 'PASS seeded Perlin, seams, bounds, rules, rotation, load order, suppression, recursion'
NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/session.test.cjs "$out/module"
node --experimental-default-type=module network/world/observe.test.mjs "$out/module"
bash tools/world/prepare-demo.sh "$out/Survey" "$out/module/Frame.json"
refs=("-r:$data/NetStandard/ref/2.1.0/netstandard.dll")
for reference in "$data"/PlaybackEngines/WebGLSupport/Managed/UnityEngine.{CoreModule,PhysicsModule,JSONSerializeModule,InputLegacyModule,IMGUIModule}.dll; do
  refs+=("-r:$reference")
done
compile() {
  "$data/NetCoreRuntime/dotnet" "$data/DotNetSdkRoslyn/csc.dll" -noconfig -nologo -nostdlib -langversion:9.0 \
    -target:library -deterministic -nowarn:0618,0649 "${refs[@]}" "$@"
}
dll="$out/Brooswit.StaticVoid.Runtime.dll"
compile -out:"$dll" "$rt"/*.cs
compile -out:"$out/Survey.dll" -r:"$dll" "$sample"/*.cs tools/world/demo/SurveyEntry.cs
echo 'PASS package + separate survey consumer C# compile'
if [[ -n "${COMPAT_GAME:-}" ]]; then
  cmp "$rt/SeededDungeonGenerator.cs" "$COMPAT_GAME/$rt/SeededDungeonGenerator.cs"
  mcs -out:"$out/facing.exe" "$rt/SeededDungeonGenerator.cs" "$COMPAT_GAME/tools/TestDungeonFacing.cs"
  "$mono/bin/mono" "$out/facing.exe"
  compile -out:"$out/Consumer.dll" -r:"$dll" "$COMPAT_GAME"/Assets/Scripts/*.cs
  echo 'PASS consumer C# compile against new package and unchanged dungeon generator'
fi
printf 'Offline build and demo: %s\n' "$out"
